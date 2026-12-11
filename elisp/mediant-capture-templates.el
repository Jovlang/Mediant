;;; mediant-capture-templates.el --- Org capture templates for Mediant.org -*- lexical-binding: t; -*-

;; Author: Mediant
;; Version: 0.1.0
;; Package-Requires: ((emacs "27.1") (org "9.5"))
;; Keywords: outlines, calendar

;;; Commentary:

;; Registers org-capture templates that append entries to the Tasks and
;; Events sections of a Mediant.org file.
;;
;; Templates:
;;   t  To-do task                   — plain TODO heading
;;   w  Waiting task                 — plain WAITING heading
;;   y  Someday task                 — plain SOMEDAY heading
;;   f  Completed task               — plain DONE heading
;;   d  Task with deadline           — choose a status, then a DEADLINE
;;   s  Scheduled task               — choose a status, then a SCHEDULED date
;;   b  Scheduled task with deadline — choose a status, then both dates
;;   e  Event                        — plain heading with a standalone timestamp
;;   W  Weekly event                 — event with a +1w repeating timestamp
;;   m  Monthly event                — event with a +1m repeating timestamp
;;   Y  Yearly event                 — event with a +1y repeating timestamp
;;
;; Load this file after org-capture is available:
;;
;;   (add-to-list 'load-path "/path/to/Mediant/elisp")
;;   (load "mediant-capture-templates")

;;; Code:

(defvar org-time-was-given)
(defvar org-end-time-was-given)

(defun mediant--read-timestamp (&optional repeater prompt)
  "Prompt for a date/time and return an active Org timestamp string.
If REPEATER (e.g. \"+1w\") is non-nil, embed it inside the brackets.
PROMPT overrides the default minibuffer prompt."
  (let ((time (org-read-date nil t nil (or prompt "Date: "))))
    (concat "<" (format-time-string
                 (if org-time-was-given "%Y-%m-%d %a %H:%M" "%Y-%m-%d %a")
                 time)
            (if org-end-time-was-given (concat "-" org-end-time-was-given) "")
            (if repeater (concat " " repeater) "")
            ">")))

(defun mediant--capture-planned-task (&rest fields)
  "Prompt for a task status and dates for the Org planning FIELDS."
  (let* ((status (completing-read "Task status: "
                                  '("TODO" "WAITING" "SOMEDAY" "DONE")
                                  nil t nil nil "TODO"))
         (planning
          (mapconcat (lambda (field)
                       (concat field ": "
                               (mediant--read-timestamp nil
                                                        (concat (capitalize field) ": "))))
                     fields " ")))
    (concat "* " status " %?\n" planning "\n")))

(with-eval-after-load 'org-capture
  (let ((mediant-file (expand-file-name "Mediant.org" org-directory)))
    (dolist (template
           `(("t" "To-do task" entry
              (file+headline ,mediant-file "Tasks")
              "* TODO %?\n")
             ("w" "Waiting task" entry
              (file+headline ,mediant-file "Tasks")
              "* WAITING %?\n")
             ("y" "Someday task" entry
              (file+headline ,mediant-file "Tasks")
              "* SOMEDAY %?\n")
             ("f" "Completed task" entry
              (file+headline ,mediant-file "Tasks")
              "* DONE %?\n")
             ("d" "Task with deadline" entry
              (file+headline ,mediant-file "Tasks")
              (function ,(lambda ()
                           (mediant--capture-planned-task "DEADLINE"))))
             ("s" "Scheduled task" entry
              (file+headline ,mediant-file "Tasks")
              (function ,(lambda ()
                           (mediant--capture-planned-task "SCHEDULED"))))
             ;; Note: DEADLINE and SCHEDULED must be on the same line (separated
             ;; by a space), in that order, for Mediant (and Org agenda) to
             ;; parse them as planning info.
             ("b" "Scheduled task with deadline" entry
              (file+headline ,mediant-file "Tasks")
              (function ,(lambda ()
                           (mediant--capture-planned-task "DEADLINE" "SCHEDULED"))))
             ("e" "Event" entry
              (file+headline ,mediant-file "Events")
              (function ,(lambda ()
                           (concat "* %?\n" (mediant--read-timestamp nil "Event: ") "\n"))))
             ("W" "Weekly event" entry
              (file+headline ,mediant-file "Events")
              (function ,(lambda ()
                           (concat "* %?\n" (mediant--read-timestamp "+1w" "Weekly: ") "\n"))))
             ("m" "Monthly event" entry
              (file+headline ,mediant-file "Events")
              (function ,(lambda ()
                           (concat "* %?\n" (mediant--read-timestamp "+1m" "Monthly: ") "\n"))))
             ("Y" "Yearly event" entry
              (file+headline ,mediant-file "Events")
              (function ,(lambda ()
                           (concat "* %?\n" (mediant--read-timestamp "+1y" "Yearly: ") "\n"))))))
      (add-to-list 'org-capture-templates template t))))

(provide 'mediant-capture-templates)

;;; mediant-capture-templates.el ends here
