;;; mediant.el --- Browse and update tasks in live Org buffers -*- lexical-binding: t; -*-

;; Version: 0.1.0
;; Package-Requires: ((emacs "27.1") (org "9.5"))

;;; Commentary:

;; Run M-x mediant for seven days from today, or C-u M-x mediant
;; to select a file or directory.  RET visits a timestamp or task heading.
;; SPC toggles completion and s changes a task status in the source buffer.
;; It works independently of mediant-org-agenda-mode.

;;; Code:

(require 'mediant-edit)

(defvar-local mediant--source nil)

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
        (user-error "Widen the source buffer to visit this row")))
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

(defun mediant--tick (view)
  "Refresh a visible VIEW on a new minute or live source change."
  (when (and (buffer-live-p view) (get-buffer-window view t))
    (with-current-buffer view
      (when (and (derived-mode-p 'mediant-mode)
                 (or (not (equal mediant--minute (format-time-string "%Y-%m-%d %H:%M")))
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
           (message "Mediant paused: %s. Press g to retry" (error-message-string err))))))))

(defun mediant--refresh (automatic)
  "Read sources and redraw, reusing unchanged snapshots when AUTOMATIC.
Only manual refresh opens files.  Timer callbacks must never prompt."
  (let* ((sources (if automatic (mapcar #'car mediant--snapshots)
                    (mediant--source-buffers mediant--source)))
         (snapshots
          (mapcar (lambda (source)
                    (unless (buffer-live-p source) (user-error "Source closed"))
                    (let ((saved (assq source mediant--snapshots))
                          (tick (buffer-chars-modified-tick source)))
                      (list source tick
                            (if (and automatic (equal tick (cadr saved))) (nth 2 saved)
                              (mediant--read-sources source))
                            (buffer-modified-p source))))
                  sources))
         (entries (cl-loop for snapshot in snapshots append (nth 2 snapshot)))
         (today (mediant--today))
         (minute (format-time-string "%Y-%m-%d %H:%M"))
         (agenda (unless mediant--browse (mediant--project-agenda entries today minute mediant--deadlines-on-days)))
         (inhibit-read-only t))
    (setq mediant--index (mediant--contexts entries))
    (erase-buffer)
    (setq mode-name (if mediant--browse "Mediant · Stored dates"
                      (format "Mediant · %d days" mediant--days)))
    (when-let* ((pending (mediant--pending-sources)))
      (insert (propertize (concat "Unsaved: " (mapconcat #'buffer-name pending ", ")
                                 "    C-c C-s save\n") 'face 'warning)))
    (if mediant--browse
        (let ((stamps (mediant--stored-dates entries)))
          (if stamps (mapc #'mediant--insert-row stamps)
            (insert "No active timestamps.\n")))
      (mediant--insert-agenda agenda today))
    (setq mediant--snapshots snapshots mediant--minute minute)
    (goto-char (point-min))
    (goto-char (or (text-property-not-all (point-min) (point-max) 'mediant-target nil)
                   (point-min)))
    (set-buffer-modified-p nil)))

(defun mediant-refresh ()
  "Rebuild the view, checking files and directory membership."
  (interactive)
  (mediant--refresh nil)
  (unless mediant--timer
    (setq mediant--timer (run-at-time 1 1 #'mediant--tick (current-buffer)))))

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
  (setq mediant--browse (not mediant--browse))
  (mediant-refresh))

(defvar mediant-mode-map
  (let ((map (make-sparse-keymap)))
    (set-keymap-parent map special-mode-map)
    map))

;; Reloading the library keeps the original map, including in open views.
;; Install new defaults without replacing local user bindings.
(dolist (binding '(("RET" . mediant-visit)
                   ("w" . mediant-show-source)
                   ("SPC" . mediant-toggle-done)
                   ("s" . mediant-set-status)
                   ("C-c C-s" . mediant-save-sources)
                   ("n" . mediant-next-week)
                   ("p" . mediant-previous-week)
                   ("t" . mediant-today)
                   ("v" . mediant-toggle-dates)
                   ("m" . mediant-toggle-range)
                   ("h" . mediant-toggle-empty-days)
                   ("d" . mediant-toggle-completed)
                   ("u" . mediant-toggle-deadlines)
                   ("i" . mediant-toggle-grid)
                   ("#" . mediant-toggle-tags)
                   ("TAB" . mediant-toggle-section)
                   ("b" . mediant-toggle-description)
                   ("c" . mediant-toggle-checklist)
                   ("/" . mediant-search)
                   ("f" . mediant-filter)
                   ("x" . mediant-clear-filters)
                   ("?" . describe-mode)
                   ("g" . mediant-refresh)))
  (let* ((key (kbd (car binding)))
         (current (lookup-key mediant-mode-map key)))
    (when (or (null current) (eq current (lookup-key special-mode-map key)))
      (define-key mediant-mode-map key (cdr binding)))))

(define-derived-mode mediant-mode special-mode "Mediant"
  "Browse dates and task lists from Org sources.
Search matches all words in titles, project names and tags.  Use f to
combine status, priority and tag filters, and x to clear all filters.
SPC toggles a checkbox or completes/reopens a task.  Use s to change
status without advancing dates.  C-c C-s offers to save changed buffers.
Use normal undo in the source buffer.
Use b for descriptions, c for checklists and RET to visit a checkbox.
TAB folds a nonempty day or section.  Search temporarily expands matching folds.
Use m for 7 or 30 days, h for empty days, d for closed and skipped rows,
u for deadline placement, i for time guides and # for tag visibility.

\\{mediant-mode-map}"
  (setq-local truncate-lines nil truncate-partial-width-windows nil word-wrap t)
  (add-hook 'quit-window-hook #'mediant--stop-timer nil t)
  (add-hook 'kill-buffer-hook #'mediant--stop-timer nil t)
  (add-hook 'change-major-mode-hook #'mediant--stop-timer nil t))

;;;###autoload
(defun mediant (&optional target)
  "Show seven days from TARGET, `mediant-sources' or the current Org buffer.
With a prefix argument, prompt for a file or directory."
  (interactive (list (when current-prefix-arg
                       (read-file-name "Org file or directory: " nil nil t))))
  (let* ((choice (or target mediant-sources
                     (and (derived-mode-p 'org-mode) (current-buffer))
                     (read-file-name "Org file or directory: " nil nil t)))
         ;; Resolve relative names in the invoking buffer before switching.
         (source (cond ((bufferp choice) choice)
                       ((stringp choice) (expand-file-name choice))
                       (t (mapcar #'expand-file-name choice))))
         (existing (get-buffer "*Mediant*"))
         (view (or existing (get-buffer-create "*Mediant*"))))
    (when (and existing (not (eq (buffer-local-value 'major-mode view) 'mediant-mode)))
      (user-error "The buffer *Mediant* is already in use"))
    (with-current-buffer view
      (mediant-mode)
      (setq mediant--source source)
      (mediant-refresh))
    (pop-to-buffer view)))

(provide 'mediant)
;;; mediant.el ends here
