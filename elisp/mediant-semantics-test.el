;;; mediant-semantics-test.el --- Shared Org behavior examples -*- lexical-binding: t; -*-

;;; Code:

(require 'ert)
(require 'json)
(require 'mediant)

(defconst mediant-test--semantics
  (let ((json-object-type 'alist)
        (json-array-type 'list)
        (json-false nil))
    (json-read-file (expand-file-name "../test/semantics.json"
                                     (file-name-directory (or load-file-name buffer-file-name))))))

(defun mediant-test--org (lines)
  "Represent LINES as a newline-terminated Org document."
  (concat (string-join lines "\n") "\n"))

(defmacro mediant-test--examples (group &rest body)
  "Run BODY for each shared example in GROUP in a fresh Org buffer."
  (declare (indent 1))
  `(let* ((now (alist-get 'now mediant-test--semantics))
          (today (mediant-org-agenda--iso-to-abs (substring now 0 10))))
     (dolist (example (alist-get ,group mediant-test--semantics))
       (ert-info ((alist-get 'name example))
         (with-temp-buffer
           (insert (mediant-test--org (alist-get 'source example)))
           (org-mode)
           (goto-char (point-min))
           (let ((entries (mediant--source-entries)))
             ,@body))))))

(ert-deftest mediant-shared-inbox ()
  (mediant-test--examples 'inbox
    (let ((buffer-file-name (expand-file-name (alist-get 'file example))))
      (should (equal (cl-loop for group in (mediant--inbox-items entries)
                              collect (mapcar #'mediant--entry-title group))
                     (alist-get 'groups example))))))

(ert-deftest mediant-shared-outlines ()
  (mediant-test--examples 'outlines
    (let* ((agenda (mediant--project-agenda entries today now))
           (index (mediant--overview-contexts agenda)))
      (should (equal (cl-loop for entry in (mediant--overview-tasks agenda)
                              for ctx = (mediant--entry-context entry index)
                              collect (list (mediant--entry-title entry)
                                            (mediant--context-state ctx)
                                            (car (mediant--context-projects ctx))))
                     (alist-get 'tasks example)))
      (should (equal (cl-loop for (date . entry) in (mediant--overview-later agenda)
                              for ctx = (mediant--entry-context entry index)
                              collect (list (mediant--entry-title entry) date
                                            (car (mediant--context-projects ctx))))
                     (alist-get 'later example)))
      (should (equal (mapcar #'mediant--entry-title (mediant--overview-waiting agenda))
                     (alist-get 'waiting example))))))

(ert-deftest mediant-shared-calendars ()
  (mediant-test--examples 'calendars
    (let* ((agenda (mediant--project-agenda entries today now t))
           (days (mediant--week (mediant--overview-calendar agenda) today (alist-get 'days example)))
           rows)
      (dolist (day days)
        (dolist (stamp (cdr day))
          (push (list (mediant-org-agenda--abs-to-iso (car day))
                      (mediant--stamp-title stamp)
                      (when-let* ((base (mediant--stamp-base stamp)))
                        (mediant-org-agenda--abs-to-iso base))
                      (mediant--clock-label (mediant--stamp-time stamp))
                      (mediant--stamp-skipped stamp) (mediant--stamp-note stamp))
                rows)))
      (should (equal (nreverse rows) (alist-get 'rows example))))))

(ert-deftest mediant-shared-edits ()
  (mediant-test--examples 'edits
    (let ((entry (car entries))
          (action (alist-get 'action example))
          (system-time-locale "C")
          (fixed (pcase-let ((`(,month ,day ,year) (calendar-gregorian-from-absolute today)))
                   (encode-time 0 (string-to-number (substring now 14))
                                (string-to-number (substring now 11 13)) day month year)))
          (format-time (symbol-function 'format-time-string))
          (decode (symbol-function 'decode-time)))
      (narrow-to-region (point-min) (save-excursion (outline-next-heading) (point)))
      (cl-letf (((symbol-function 'format-time-string)
                 (lambda (format &optional time zone)
                   (funcall format-time format (or time fixed) zone)))
                ((symbol-function 'decode-time)
                 (lambda (&optional time &rest args)
                   (apply decode (or time fixed) args))))
        (if (equal action "complete")
            (mediant--complete entry)
          (mediant--write-status entry action)))
      (widen)
      (should (equal (buffer-string) (mediant-test--org (alist-get 'expected example)))))))

(provide 'mediant-semantics-test)
;;; mediant-semantics-test.el ends here
