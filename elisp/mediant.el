;;; mediant.el --- Browse dated Org entries at their source -*- lexical-binding: t; -*-

;; Version: 0.1.0
;; Package-Requires: ((emacs "27.1") (org "9.5"))

;;; Commentary:

;; Run M-x mediant in an Org buffer.  This first view lists stored active
;; timestamps, including planning fields.  RET follows the exact timestamp.
;; It works independently of mediant-org-agenda-mode.

;;; Code:

(require 'cl-lib)
(require 'org)
(require 'org-element)

(cl-defstruct mediant--stamp heading title kind start end raw)

(defun mediant--read-stamp (heading stamp kind)
  "Return a source reference for an active STAMP of KIND under HEADING."
  (when (and stamp (memq (org-element-property :type stamp) '(active active-range)))
    (let ((start (org-element-property :begin stamp))
          (raw (org-element-property :raw-value stamp)))
      (make-mediant--stamp
       :heading (org-element-property :begin heading)
       :title (org-element-property :raw-value heading)
       :kind kind :start start :end (+ start (length raw)) :raw raw))))

(defun mediant--source-stamps ()
  "Read active timestamps in source order from the whole current Org buffer."
  (save-excursion
    (save-restriction
      (widen)
      (let (stamps)
        (org-element-map (org-element-parse-buffer) '(timestamp planning)
          (lambda (node)
            (let ((heading (org-element-lineage node '(headline))))
              (when (and heading
                         (not (cl-some (lambda (ancestor)
                                         (org-element-property :commentedp ancestor))
                                       (org-element-lineage node))))
                (if (eq (org-element-type node) 'planning)
                    (dolist (field '((:scheduled . scheduled) (:deadline . deadline)))
                      (let ((stamp (org-element-property (car field) node)))
                        (push (mediant--read-stamp heading stamp (cdr field)) stamps)))
                  (push (mediant--read-stamp heading node 'event) stamps))))))
        ;; Org stores planning fields as properties regardless of source order.
        (sort (delq nil stamps)
              (lambda (a b) (< (mediant--stamp-start a) (mediant--stamp-start b))))))))

(defvar-local mediant--source nil)
(defvar-local mediant--tick nil)

(defun mediant--check-source ()
  "Ensure the original Org buffer is still available."
  (unless (and (buffer-live-p mediant--source)
               (with-current-buffer mediant--source (derived-mode-p 'org-mode)))
    (user-error "Open Mediant again from a live Org buffer")))

(defun mediant-visit ()
  "Visit the exact source timestamp at point."
  (interactive)
  (mediant--check-source)
  (let ((stamp (get-text-property (line-beginning-position) 'mediant-stamp)))
    (unless stamp (user-error "Choose a dated row"))
    (unless (equal mediant--tick (buffer-chars-modified-tick mediant--source))
      (user-error "Source changed. Press g to refresh and select the row again"))
    (with-current-buffer mediant--source
      (unless (<= (point-min) (mediant--stamp-start stamp) (mediant--stamp-end stamp) (point-max))
        (user-error "Widen the source buffer to visit this timestamp")))
    (pop-to-buffer mediant--source)
    (goto-char (mediant--stamp-start stamp))
    (if (fboundp 'org-fold-show-context)
        (org-fold-show-context)
      ;; Org 9.5 predates org-fold.
      (with-suppressed-warnings ((obsolete org-show-context))
        (org-show-context)))))

(defun mediant-refresh ()
  "Rebuild the dated rows from the live source, including unsaved edits."
  (interactive)
  (mediant--check-source)
  (let* ((tick (buffer-chars-modified-tick mediant--source))
         (stamps (with-current-buffer mediant--source (mediant--source-stamps)))
         (inhibit-read-only t))
    (erase-buffer)
    (setq mediant--tick tick)
    (insert (propertize (buffer-name mediant--source) 'face 'bold)
            "    RET visit    g refresh    q quit\n\n")
    (if (null stamps)
        (insert "No active timestamps.\n")
      (dolist (stamp stamps)
        (insert (propertize
                 (format "%-10s  %-24s  %s\n" (mediant--stamp-kind stamp)
                         (mediant--stamp-raw stamp) (mediant--stamp-title stamp))
                 'mediant-stamp stamp))))
    (goto-char (point-min))
    (forward-line 2)
    (set-buffer-modified-p nil)))

(defvar mediant-mode-map
  (let ((map (make-sparse-keymap)))
    (set-keymap-parent map special-mode-map)
    (define-key map (kbd "RET") #'mediant-visit)
    (define-key map (kbd "g") #'mediant-refresh)
    map))

(define-derived-mode mediant-mode special-mode "Mediant"
  "Browse stored dates from an Org buffer.")

;;;###autoload
(defun mediant ()
  "Browse dated rows from the current Org buffer in a read-only view."
  (interactive)
  (unless (derived-mode-p 'org-mode)
    (user-error "Run Mediant from an Org buffer"))
  (let* ((source (current-buffer))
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
