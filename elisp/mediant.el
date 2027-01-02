;;; mediant.el --- Browse and update tasks in live Org buffers -*- lexical-binding: t; -*-

;; Version: 0.1.0
;; Package-Requires: ((emacs "27.1") (org "9.5"))

;;; Commentary:

;; Run M-x mediant for seven days from today, or C-u M-x mediant
;; to select a file or directory.  RET visits a timestamp or task heading.
;; d toggles completion and s changes a task status in the source buffer.
;; It works independently of mediant-org-agenda-mode.

;;; Code:

(require 'mediant-edit)

(defvar-local mediant--source nil)

(autoload 'mediant-menu "mediant-menu" "Rediger Mediant-felt i Org." t)
(autoload 'mediant-capture "mediant-menu" "Skriv en ny oppføring med Org." t)

(unless (lookup-key org-mode-map (kbd "C-c m"))
  (define-key org-mode-map (kbd "C-c m") #'mediant-menu))

(defun mediant-show-source ()
  "Show the source of the current row without leaving the agenda."
  (interactive)
  (let* ((target (get-text-property (line-beginning-position) 'mediant-target))
         (source (mediant--verified-source target)))
    (message "%s%s" (or (buffer-file-name source) (buffer-name source))
             (if (buffer-modified-p source) "*" ""))))

(defun mediant-visit ()
  "Visit the source timestamp or heading at point."
  (interactive)
  (let* ((target (get-text-property (line-beginning-position) 'mediant-target))
         (source (mediant--verified-source target)))
    (with-current-buffer source
      (unless (<= (point-min) (mediant--location-start target) (mediant--location-end target) (point-max))
        (user-error (mediant--text 'widen))))
    (pop-to-buffer source)
    (goto-char (mediant--location-start target))
    (if (fboundp 'org-fold-show-context)
        (org-fold-show-context)
      ;; Org 9.5 predates org-fold.
      (with-suppressed-warnings ((obsolete org-show-context))
        (org-show-context)))))

(defvar-local mediant--timer nil)
(defvar-local mediant--snapshots nil)
(defvar-local mediant--minute nil)

(defun mediant--stop-timer ()
  "Release the timer owned by this view."
  (when mediant--timer
    (cancel-timer mediant--timer)
    (setq mediant--timer nil)))

(defun mediant--restore-row (text line column)
  "Return to the nearest matching TEXT after refreshing LINE and COLUMN."
  (goto-char (point-min))
  (forward-line (1- line))
  (unless (or (string-empty-p text)
              (equal text (buffer-substring-no-properties (line-beginning-position) (line-end-position))))
    (let ((origin (point)) best)
      (goto-char (point-min))
      (while (search-forward text nil t)
        (let ((pos (match-beginning 0)))
          (when (and (= pos (line-beginning-position)) (eolp)
                     (or (not best) (< (abs (- pos origin)) (abs (- best origin)))))
            (setq best pos))))
      (goto-char (or best origin))))
  (move-to-column column))

(defun mediant--current-minute ()
  "Return the local ISO minute for availability and refresh checks."
  (format-time-string "%Y-%m-%d %H:%M"))

(defun mediant--tick (view)
  "Refresh a visible VIEW on a new minute or live source change."
  (when (and (buffer-live-p view) (get-buffer-window view t))
    (with-current-buffer view
      (when (and (derived-mode-p 'mediant-mode)
                 (or (not (equal mediant--minute (mediant--current-minute)))
                     (cl-some (lambda (snapshot)
                                (let ((source (car snapshot)))
                                  (or (not (buffer-live-p source))
                                      (not (eq (nth 3 snapshot) (buffer-modified-p source)))
                                      (/= (cadr snapshot) (buffer-chars-modified-tick source)))))
                              mediant--snapshots)))
        (condition-case err
            (let ((line (line-number-at-pos))
                  (text (buffer-substring-no-properties (line-beginning-position) (line-end-position)))
                  (col (current-column)))
              (mediant--refresh t)
              (mediant--restore-row text line col))
          (error
           (mediant--stop-timer)
           (message (mediant--text 'paused) (error-message-string err))))))))

(defun mediant--view-sources ()
  "Include the capture destination when starting from a live Org buffer."
  (let ((buffers (mediant--source-buffers mediant--source)))
    (when (bufferp mediant--source)
      (let* ((file (buffer-file-name mediant--source))
             (inbox (expand-file-name "inbox.org" (if file (file-name-directory file) org-directory))))
        (when (and (or file (eq mediant--browse 'inbox))
                   (mediant--regular-org-file-p inbox))
          (setq buffers (delete-dups (append buffers (mediant--source-buffers (list inbox))))))))
    buffers))

(defun mediant--refresh (automatic)
  "Read sources and redraw, reusing unchanged snapshots when AUTOMATIC.
Only manual refresh opens files.  Timer callbacks must never prompt."
  (let* ((sources (if automatic (mapcar #'car mediant--snapshots)
                    (mediant--view-sources)))
         (snapshots
          (mapcar (lambda (source)
                    (unless (buffer-live-p source) (user-error (mediant--text 'closed)))
                    (let ((saved (assq source mediant--snapshots))
                          (tick (buffer-chars-modified-tick source)))
                      (list source tick
                            (if (and automatic (equal tick (cadr saved))) (nth 2 saved)
                              (mediant--read-sources source))
                            (buffer-modified-p source))))
                  sources))
         (entries (cl-loop for snapshot in snapshots append (nth 2 snapshot)))
         (today (mediant--today))
         (minute (mediant--current-minute))
         (agenda (unless mediant--browse (mediant--project-agenda entries today minute mediant--deadlines-on-days)))
         (inhibit-read-only t))
    (setq mediant--index (if agenda (mediant--overview-contexts agenda) (mediant--contexts entries minute)))
    (erase-buffer)
    (setq mode-name (pcase mediant--browse
                      ('inbox (mediant--text 'inbox))
                      ('dates (mediant--text 'stored))
                      (_ (format (mediant--text 'range) mediant--days))))
    (when-let* ((pending (mediant--pending-sources)))
      (insert (propertize (concat (mediant--text 'unsaved) (mapconcat #'buffer-name pending ", ")
                                 (mediant--text 'save)) 'face 'warning)))
    (pcase mediant--browse
      ('inbox (mediant--insert-inbox (mediant--inbox-items entries)))
      ('dates
       (let ((stamps (mediant--stored-dates entries)))
         (if stamps (mapc #'mediant--insert-row stamps)
           (insert (mediant--text 'empty-dates)))))
      (_ (mediant--insert-agenda agenda today)))
    (setq mediant--snapshots snapshots mediant--minute minute)
    (goto-char (point-min))
    (goto-char (or (text-property-not-all (point-min) (point-max) 'mediant-target nil)
                   (point-min)))
    (set-buffer-modified-p nil)))

(defun mediant--start-timer ()
  "Resume live updates in this agenda unless already running."
  (unless mediant--timer
    (setq mediant--timer (run-at-time 1 1 #'mediant--tick (current-buffer)))))

(defun mediant-refresh ()
  "Rebuild the view, checking files and directory membership."
  (interactive)
  (mediant--refresh nil)
  (mediant--start-timer))

(defun mediant--show-week (offset)
  "Show the period starting OFFSET days from today."
  (setq mediant--offset offset mediant--browse nil)
  (mediant-refresh))

(defun mediant-next-week ()
  "Show the following period."
  (interactive)
  (mediant--show-week (+ mediant--offset mediant--days)))

(defun mediant-previous-week ()
  "Show the preceding period."
  (interactive)
  (mediant--show-week (- mediant--offset mediant--days)))

(defun mediant-today ()
  "Return to the period starting today."
  (interactive)
  (mediant--show-week 0))

(defun mediant-toggle-dates ()
  "Switch between the agenda and all stored dates in source order."
  (interactive)
  (setq mediant--browse (unless (eq mediant--browse 'dates) 'dates))
  (mediant-refresh))

(defun mediant-toggle-inbox ()
  "Switch between the agenda and unprocessed headings in inbox.org."
  (interactive)
  (setq mediant--browse (unless (eq mediant--browse 'inbox) 'inbox))
  (mediant-refresh))

(defvar mediant-mode-map
  (let ((map (make-sparse-keymap)))
    (set-keymap-parent map special-mode-map)
    map))

(defun mediant-set-language (language)
  "Use LANGUAGE for this session and refresh the open Mediant view."
  (interactive
   (let ((choices '(("Norsk bokmål" . nb) ("English" . en) ("Italiano" . it) ("Deutsch" . de))))
     (list (cdr (assoc (completing-read (mediant--text 'language) choices nil t nil nil
                                        (car (rassoc mediant-language choices))) choices)))))
  (setq mediant-language language)
  (when-let* ((view (get-buffer "*Mediant*")))
    (with-current-buffer view
      (when (derived-mode-p 'mediant-mode)
        (let ((line (line-number-at-pos))
              (column (current-column)))
          (mediant--refresh t)
          (mediant--restore-row "" line column))))))

;; Reloading the library keeps the original map, including in open views.
;; Retire the old completion shortcuts when reloading an existing map.
(when (eq (lookup-key mediant-mode-map (kbd "SPC")) 'mediant-toggle-done)
  (define-key mediant-mode-map (kbd "SPC") (lookup-key special-mode-map (kbd "SPC")))
  (when (eq (lookup-key mediant-mode-map "d") 'mediant-toggle-completed)
    (define-key mediant-mode-map "d" nil)))

;; Install new defaults without replacing local user bindings.
(dolist (binding '(("RET" . mediant-visit)
                   ("w" . mediant-show-source)
                   ("a" . mediant-capture)
                   ("d" . mediant-toggle-done)
                   ("s" . mediant-set-status)
                   ("e" . mediant-menu)
                   ("C-c m" . mediant-menu)
                   ("C-c C-s" . mediant-save-sources)
                   ("n" . next-line)
                   ("p" . previous-line)
                   ("N" . mediant-next-week)
                   ("P" . mediant-previous-week)
                   ("t" . mediant-today)
                   ("v" . mediant-toggle-dates)
                   ("I" . mediant-toggle-inbox)
                   ("m" . mediant-toggle-range)
                   ("h" . mediant-toggle-empty-days)
                   ("D" . mediant-toggle-completed)
                   ("u" . mediant-toggle-deadlines)
                   ("i" . mediant-toggle-grid)
                   ("#" . mediant-toggle-tags)
                   ("W" . mediant-toggle-waiting-groups)
                   ("M" . mediant-toggle-someday-groups)
                   ("TAB" . mediant-toggle-section)
                   ("b" . mediant-toggle-description)
                   ("c" . mediant-toggle-checklist)
                   ("/" . mediant-search)
                   ("f" . mediant-filter)
                   ("x" . mediant-clear-filters)
                   ("L" . mediant-set-language)
                   ("?" . describe-mode)
                   ("g" . mediant-refresh)))
  (let* ((key (kbd (car binding)))
         (current (lookup-key mediant-mode-map key)))
    (when (or (null current) (eq current (lookup-key special-mode-map key))
              ;; Migrate the previous period keys in open views.
              (and (equal key "n") (eq current 'mediant-next-week))
              (and (equal key "p") (eq current 'mediant-previous-week)))
      (define-key mediant-mode-map key (cdr binding)))))

(define-derived-mode mediant-mode special-mode "Mediant"
  "Browse Org days and tasks.  Press L to change language."
  (setq-local truncate-lines nil truncate-partial-width-windows nil word-wrap t)
  (add-hook 'quit-window-hook #'mediant--stop-timer nil t)
  (add-hook 'kill-buffer-hook #'mediant--stop-timer nil t)
  (add-hook 'change-major-mode-hook #'mediant--stop-timer nil t))

(put 'mediant-mode 'function-documentation
     '(concat (mediant--localized mediant--mode-help) "\n\n\\{mediant-mode-map}"))

;;;###autoload
(defun mediant (&optional target)
  "Return to the existing agenda, or open one from the configured sources.
With a prefix argument, choose a new file or directory.  An explicit
TARGET starts a fresh view even when an agenda is already open."
  (interactive (list (when current-prefix-arg
                       (read-file-name (mediant--text 'source) nil nil t))))
  (let ((view (get-buffer "*Mediant*")))
    (when (and view (not (eq (buffer-local-value 'major-mode view) 'mediant-mode)))
      (user-error (mediant--text 'in-use)))
    (if (and view (not target) (buffer-local-value 'mediant--minute view))
        (progn
          (pop-to-buffer view)
          (mediant--start-timer)
          (mediant--tick view))
      (let* ((choice (or target mediant-sources
                         (and (derived-mode-p 'org-mode) (current-buffer))
                         (read-file-name (mediant--text 'source) nil nil t)))
             ;; Resolve relative names in the invoking buffer before switching.
             (source (cond ((bufferp choice) choice)
                           ((stringp choice) (expand-file-name choice))
                           (t (mapcar #'expand-file-name choice)))))
        (setq view (get-buffer-create "*Mediant*"))
        (with-current-buffer view
          (mediant-mode)
          (setq mediant--source source)
          (mediant-refresh))
        (pop-to-buffer view)))))

(provide 'mediant)
;;; mediant.el ends here
