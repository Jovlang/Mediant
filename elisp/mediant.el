;;; mediant.el --- Browse dated Org entries at their source -*- lexical-binding: t; -*-

;; Version: 0.1.0
;; Package-Requires: ((emacs "27.1") (org "9.5"))

;;; Commentary:

;; Run M-x mediant for seven days from today, or C-u M-x mediant
;; to select a file or directory.  RET visits a timestamp or task heading.
;; It works independently of mediant-org-agenda-mode.

;;; Code:

(require 'mediant-agenda)

(defvar-local mediant--source nil)
(defvar-local mediant--offset 0)
(defvar-local mediant--browse nil)

(defun mediant-visit ()
  "Visit the source timestamp or heading at point."
  (interactive)
  (let* ((target (get-text-property (line-beginning-position) 'mediant-target))
         (source (and target (mediant--location-buffer target))))
    (unless target (user-error "Choose an agenda row"))
    (unless (and (buffer-live-p source)
                 (with-current-buffer source (derived-mode-p 'org-mode))
                 (equal (mediant--location-tick target) (buffer-chars-modified-tick source)))
      (user-error "Source changed. Press g to refresh and select the row again"))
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

(defun mediant--insert-line (target text)
  "Insert TEXT with a verified navigation TARGET and source name."
  (let ((source (mediant--location-buffer target)))
    (insert (propertize
             (concat "  " text "  "
                     (propertize (concat (buffer-name source)
                                         (if (buffer-modified-p source) "*" ""))
                                 'face 'shadow)
                     "\n")
             'mediant-target target))))

(defun mediant--occurrence-title (stamp)
  "Describe the displayed STAMP without changing its stored title."
  (let* ((base (mediant--stamp-base stamp))
         (day (mediant--stamp-first stamp))
         (years (and base (mediant--stamp-years stamp)
                     (- (nth 2 (calendar-gregorian-from-absolute base))
                        (string-to-number (substring (mediant--stamp-raw stamp) 1 5)))))
         (note (mediant--stamp-note stamp)))
    (concat (if (mediant--stamp-skipped stamp) "[Skipped] " "")
            (mediant--stamp-title stamp)
            (when (and years (> years 0)) (mediant-org-agenda--years-suffix years))
            (when (and base (/= base day))
              (concat " · from " (mediant-org-agenda--abs-to-iso base)))
            (when note (concat " · " note)))))

(defun mediant--insert-row (stamp &optional day)
  "Insert STAMP on DAY or as a stored source date."
  (let ((start (point)))
    (mediant--insert-line
     stamp (format "%-11s %-10s %s"
                   (if day (or (mediant--row-time stamp day) "") (mediant--stamp-raw stamp))
                   (mediant--stamp-kind stamp) (mediant--occurrence-title stamp)))
    (when (mediant--stamp-skipped stamp)
      (add-face-text-property start (point) 'shadow))))

(defun mediant--insert-plans (label stamps today)
  "Display STAMPS with LABEL and a countdown relative to TODAY."
  (when stamps
    (insert "\n" (propertize label 'face 'bold) "\n")
    (dolist (stamp stamps)
      (let* ((day (mediant--stamp-first stamp))
             (days (- day today)))
        (mediant--insert-line
         stamp (format "%-6s %-10s %-11s %s"
                       (if (zerop days) "Today" (format "%dd" days))
                       (mediant--stamp-kind stamp)
                       (or (mediant--row-time stamp day) "")
                       (mediant--occurrence-title stamp)))))))

(defun mediant--insert-tasks (label items)
  "Display task ITEMS under LABEL, including availability for deferred rows."
  (when items
    (insert "\n" (propertize label 'face 'bold) "\n")
    (dolist (item items)
      (let* ((entry (if (consp item) (cdr item) item))
             (state (mediant--entry-state entry))
             (detail (cond ((consp item) (concat "Earliest " (car item)))
                           ((equal state "WAITING") (mediant--entry-waiting-for entry)))))
        (mediant--insert-line
         entry (concat (format "%-10s %s" state (mediant--entry-title entry))
                       (if detail (concat " · " detail) "")))))))

(defun mediant--insert-agenda (agenda today)
  "Render AGENDA with a week anchored to TODAY and the current offset."
  (mediant--insert-plans "Overdue" (mediant--overview-overdue agenda) today)
  (mediant--insert-plans "Deadlines" (mediant--overview-deadlines agenda) today)
  (dolist (group (mediant--week (mediant--overview-calendar agenda) (+ today mediant--offset)))
    (let ((day (car group)))
      (insert "\n" (propertize (mediant--day-label day)
                               'face (if (= day today) 'highlight 'bold)
                               'mediant-day day) "\n")
      (dolist (stamp (cdr group)) (mediant--insert-row stamp day))))
  (mediant--insert-tasks "Tasks" (mediant--overview-tasks agenda))
  (let ((later (mediant--overview-later agenda))
        (waiting (mediant--overview-waiting agenda)))
    (mediant--insert-tasks (format "Later · %d" (length later)) later)
    (mediant--insert-tasks (format "Waiting for · %d" (length waiting)) waiting))
  (mediant--insert-tasks "Someday/Maybe" (mediant--overview-someday agenda))
  (mediant--insert-tasks "Done" (mediant--overview-done agenda))
  (mediant--insert-tasks "Cancelled" (mediant--overview-cancelled agenda)))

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
         (agenda (unless mediant--browse (mediant--project-agenda entries today minute)))
         (inhibit-read-only t))
    (erase-buffer)
    (insert (propertize (if mediant--browse "Stored dates" "Mediant") 'face 'bold)
            "    p/n week    t today    v view    RET visit    g refresh    q quit\n")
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
  "Show the week starting OFFSET days from today."
  (setq mediant--offset offset mediant--browse nil)
  (mediant-refresh))

(defun mediant-next-week ()
  "Show the following seven days."
  (interactive)
  (mediant--show-week (+ mediant--offset 7)))

(defun mediant-previous-week ()
  "Show the preceding seven days."
  (interactive)
  (mediant--show-week (- mediant--offset 7)))

(defun mediant-today ()
  "Return to the seven days starting today."
  (interactive)
  (mediant--show-week 0))

(defun mediant-toggle-dates ()
  "Switch between the week and all stored dates in source order."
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
                   ("n" . mediant-next-week)
                   ("p" . mediant-previous-week)
                   ("t" . mediant-today)
                   ("v" . mediant-toggle-dates)
                   ("g" . mediant-refresh)))
  (let* ((key (kbd (car binding)))
         (current (lookup-key mediant-mode-map key)))
    (when (or (null current) (eq current (lookup-key special-mode-map key)))
      (define-key mediant-mode-map key (cdr binding)))))

(define-derived-mode mediant-mode special-mode "Mediant"
  "Browse dates and task lists from Org sources."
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
