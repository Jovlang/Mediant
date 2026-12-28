;;; mediant.el --- Browse dated Org entries at their source -*- lexical-binding: t; -*-

;; Version: 0.1.0
;; Package-Requires: ((emacs "27.1") (org "9.5"))

;;; Commentary:

;; Run M-x mediant for seven days from today, or C-u M-x mediant
;; to select a file or directory.  RET follows the exact timestamp.
;; It works independently of mediant-org-agenda-mode.

;;; Code:

(require 'mediant-agenda)

(defvar-local mediant--source nil)
(defvar-local mediant--offset 0)
(defvar-local mediant--browse nil)

(defun mediant-visit ()
  "Visit the exact source timestamp at point."
  (interactive)
  (let* ((stamp (get-text-property (line-beginning-position) 'mediant-stamp))
         (source (and stamp (mediant--stamp-buffer stamp))))
    (unless stamp (user-error "Choose a dated row"))
    (unless (and (buffer-live-p source)
                 (with-current-buffer source (derived-mode-p 'org-mode))
                 (equal (mediant--stamp-tick stamp) (buffer-chars-modified-tick source)))
      (user-error "Source changed. Press g to refresh and select the row again"))
    (with-current-buffer source
      (unless (<= (point-min) (mediant--stamp-start stamp) (mediant--stamp-end stamp) (point-max))
        (user-error "Widen the source buffer to visit this timestamp")))
    (pop-to-buffer source)
    (goto-char (mediant--stamp-start stamp))
    (if (fboundp 'org-fold-show-context)
        (org-fold-show-context)
      ;; Org 9.5 predates org-fold.
      (with-suppressed-warnings ((obsolete org-show-context))
        (org-show-context)))))

(defun mediant--insert-row (stamp &optional day)
  "Insert STAMP on DAY or as a stored source date."
  (let ((source (mediant--stamp-buffer stamp)))
    (insert (propertize
             (format "  %-11s %-10s %s  %s\n"
                     (if day (or (mediant--row-time stamp day) "") (mediant--stamp-raw stamp))
                     (mediant--stamp-kind stamp) (mediant--stamp-title stamp)
                     (propertize (concat (buffer-name source)
                                         (if (buffer-modified-p source) "*" ""))
                                 'face 'shadow))
             'mediant-stamp stamp))))

(defun mediant-refresh ()
  "Rebuild the view from all live sources, including unsaved edits."
  (interactive)
  (let* ((stamps (mediant--read-sources mediant--source))
         (today (mediant--today))
         (inhibit-read-only t))
    (erase-buffer)
    (insert (propertize (if mediant--browse "Stored dates" "Mediant") 'face 'bold)
            "    p/n week    t today    v view    RET visit    g refresh    q quit\n")
    (if mediant--browse
        (if stamps (mapc #'mediant--insert-row stamps)
          (insert "No active timestamps.\n"))
      (dolist (group (mediant--week stamps (+ today mediant--offset)))
        (let ((day (car group)))
          (insert "\n" (propertize (mediant--day-label day)
                                   'face (if (= day today) 'highlight 'bold)
                                   'mediant-day day) "\n")
          (dolist (stamp (cdr group)) (mediant--insert-row stamp day)))))
    (goto-char (point-min))
    (goto-char (or (text-property-not-all (point-min) (point-max) 'mediant-stamp nil)
                   (point-min)))
    (set-buffer-modified-p nil)))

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
    (define-key map (kbd "RET") #'mediant-visit)
    (define-key map (kbd "n") #'mediant-next-week)
    (define-key map (kbd "p") #'mediant-previous-week)
    (define-key map (kbd "t") #'mediant-today)
    (define-key map (kbd "v") #'mediant-toggle-dates)
    (define-key map (kbd "g") #'mediant-refresh)
    map))

(define-derived-mode mediant-mode special-mode "Mediant"
  "Browse stored dates from an Org buffer.")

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
