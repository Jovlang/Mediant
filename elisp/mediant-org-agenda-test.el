;;; mediant-org-agenda-test.el --- Tests for mediant-org-agenda -*- lexical-binding: t; -*-

;;; Code:

(require 'ert)
(require 'org)
(require 'org-agenda)
(require 'subr-x)
(require 'mediant-org-agenda)

(defun mediant-org-agenda-test--agenda-text (source start-day span)
  "Return Org agenda text for SOURCE from START-DAY spanning SPAN days."
  (let* ((file (make-temp-file "mediant-org-agenda-test" nil ".org" source))
         (org-agenda-files (list file))
         (org-agenda-span span)
         (org-agenda-start-day start-day)
         (org-agenda-use-time-grid nil)
         (org-agenda-show-all-dates t)
         (org-agenda-prefix-format "  %?-12t")
         (org-agenda-sorting-strategy '((agenda time-up priority-down category-keep)))
         (mediant-org-agenda-mode nil))
    (unwind-protect
        (progn
          (mediant-org-agenda-mode 1)
          (org-agenda-list nil)
          (with-current-buffer org-agenda-buffer-name
            (buffer-substring-no-properties (point-min) (point-max))))
      (mediant-org-agenda-mode -1)
      (when (get-buffer org-agenda-buffer-name)
        (kill-buffer org-agenda-buffer-name))
      (delete-file file))))

(defun mediant-org-agenda-test--count-matches (regexp text)
  "Return number of REGEXP matches in TEXT."
  (let ((count 0)
        (start 0))
    (while (string-match regexp text start)
      (setq count (1+ count))
      (setq start (match-end 0)))
    count))

(defun mediant-org-agenda-test--active-event (title properties &optional timestamp)
  "Return an Org active timestamp event TITLE with PROPERTIES.
TIMESTAMP defaults to a weekly 2026-04-21 17:00 timestamp."
  (concat
   "* " title "\n"
   ":PROPERTIES:\n"
   properties
   ":END:\n"
   (or timestamp "<2026-04-21 Tue 17:00 +1w>")
   "\n"))

(defun mediant-org-agenda-test--insert-agenda-line (line)
  "Insert LINE plus a newline and return the line start position."
  (let ((start (point)))
    (insert line "\n")
    start))

(ert-deftest mediant-org-agenda-test-years-locale ()
  (dolist (case '(("en_US.UTF-8" "year" "years")
                  ("nb_NO" "år" "år")
                  ("de-DE" "Jahr" "Jahre")
                  ("it_IT" "anno" "anni")
                  ("C" "year" "years")))
    (let ((system-time-locale (car case)))
      (should (equal (mediant-org-agenda--years-suffix 1)
                     (format " (1 %s)" (nth 1 case))))
      (should (equal (mediant-org-agenda--years-suffix 2)
                     (format " (2 %s)" (nth 2 case)))))))

(ert-deftest mediant-org-agenda-test-show-years ()
  (let* ((system-time-locale "C")
         (source (concat
                  (mediant-org-agenda-test--active-event "Mormor :family:" ":SHOW-YEARS: t\n" "<1935-03-29 Fri +1y>")
                  (mediant-org-agenda-test--active-event "Other" "" "<1935-03-29 Fri +1y>")
                  (mediant-org-agenda-test--active-event "TODO Task" ":SHOW-YEARS: t\n" "<1935-03-29 Fri +1y>")))
         (text (mediant-org-agenda-test--agenda-text source "2027-03-29" 1)))
    (should (string-match-p "Mormor (92 years)" text))
    (should (= 1 (mediant-org-agenda-test--count-matches "92 years" text)))))

(ert-deftest mediant-org-agenda-test-scoped-planning-exceptions ()
  (let ((text (mediant-org-agenda-test--agenda-text
               (concat "* TODO Duo\n"
                       "SCHEDULED: <2026-04-21 Tue 09:00 +1w> DEADLINE: <2026-04-21 Tue 10:00 +1w>\n"
                       ":PROPERTIES:\n:M1-SCHEDULED_2026-04-21_0900___+1W-EXCEPTION-2026-04-21: cancelled\n:END:\n")
               "2026-04-21" 1)))
    (should-not (string-match-p "09:00" text))
    (should (string-match-p "10:00.*Duo" text))))

(ert-deftest mediant-org-agenda-test-literal-drawer-is-inert ()
  (let ((text (mediant-org-agenda-test--agenda-text
               (concat "* Yoga\n<2026-04-21 Tue 17:00 +1w>\n#+begin_example\n"
                       ":PROPERTIES:\n:EXCEPTION-2026-04-21: cancelled\n:END:\n#+end_example\n")
               "2026-04-21" 1)))
    (should (string-match-p "17:00.*Yoga" text))))

(ert-deftest mediant-org-agenda-test-cancelled-recurring-occurrence-disappears ()
  (let ((text (mediant-org-agenda-test--agenda-text
               (mediant-org-agenda-test--active-event
                "Yoga"
                ":EXCEPTION-2026-04-28: cancelled\n")
               "2026-04-20"
               10)))
    (should (= 1 (mediant-org-agenda-test--count-matches "17:00[.]+ Yoga" text)))
    (should (string-match-p "Tuesday    21 April 2026" text))
    (should (string-match-p "Tuesday    28 April 2026" text))))

(ert-deftest mediant-org-agenda-test-exception-note-renders-under-matching-occurrence ()
  (let ((text (mediant-org-agenda-test--agenda-text
               (mediant-org-agenda-test--active-event
                "Yoga"
                ":EXCEPTION-NOTE-2026-04-28: Bring water\n")
               "2026-04-28"
               1)))
    (should (string-match-p "17:00[.]+ Yoga" text))
    (should (string-match-p "  - Bring water" text))))

(ert-deftest mediant-org-agenda-test-shift-changes-visible-time ()
  (let ((text (mediant-org-agenda-test--agenda-text
               (mediant-org-agenda-test--active-event
                "Yoga"
                ":EXCEPTION-2026-04-28: shift +45m\n")
               "2026-04-28"
               1)))
    (should-not (string-match-p "17:00[.]+ Yoga" text))
    (should (string-match-p "17:45[.]+ Yoga" text))
    (should (string-match-p "↪" text))))

(ert-deftest mediant-org-agenda-test-shift-across-midnight-moves-to-next-agenda-day ()
  (let ((text (mediant-org-agenda-test--agenda-text
               (mediant-org-agenda-test--active-event
                "Late Yoga"
                ":EXCEPTION-2026-04-28: shift +2h\n"
                "<2026-04-21 Tue 23:30 +1w>")
               "2026-04-28"
               2)))
    (should (string-match-p "Wednesday  29 April 2026" text))
    (should-not (string-match-p "23:30[.]+ Late Yoga" text))
    (should (string-match-p "01:30[.]+ Late Yoga" text))))

(ert-deftest mediant-org-agenda-test-reschedule-date-moves-occurrence ()
  (let ((text (mediant-org-agenda-test--agenda-text
               (mediant-org-agenda-test--active-event
                "Yoga"
                ":EXCEPTION-2026-04-28: reschedule 2026-04-29\n")
               "2026-04-28"
               2)))
    (should (= 1 (mediant-org-agenda-test--count-matches "17:00[.]+ Yoga" text)))
    (should (string-match-p "Wednesday  29 April 2026" text))
    (should (string-match-p "↪ .*17:00[.]+ Yoga" text))))

(ert-deftest mediant-org-agenda-test-reschedule-time-range-replaces-visible-range ()
  (let ((text (mediant-org-agenda-test--agenda-text
               (mediant-org-agenda-test--active-event
                "Yoga"
                ":EXCEPTION-2026-04-28: reschedule 2026-04-29 18:00-21:00\n"
                "<2026-04-21 Tue 17:00-18:00 +1w>")
               "2026-04-28"
               2)))
    (should-not (string-match-p "17:00-18:00[.]+ Yoga" text))
    (should (string-match-p "18:00-21:00 .*Yoga" text))))

(ert-deftest mediant-org-agenda-test-series-until-is-exclusive ()
  (let ((text (mediant-org-agenda-test--agenda-text
               (mediant-org-agenda-test--active-event
                "Yoga"
                ":SERIES-UNTIL: 2026-04-28\n")
               "2026-04-20"
               10)))
    (should (= 1 (mediant-org-agenda-test--count-matches "17:00[.]+ Yoga" text)))
    (should (string-match-p "Tuesday    21 April 2026" text))
    (should-not (string-match-p "Tuesday    28 April 2026\n.*Yoga" text))))

(ert-deftest mediant-org-agenda-test-moved-outside-visible-range-is-suppressed-with-base ()
  ;; Current behavior: a moved occurrence is generated only if its target day
  ;; exists in the visible agenda buffer.  The base occurrence is still
  ;; suppressed, so moving outside the current agenda range intentionally
  ;; removes it from this view; it will appear when the target date is visible.
  (let ((text (mediant-org-agenda-test--agenda-text
               (mediant-org-agenda-test--active-event
                "Yoga"
                ":EXCEPTION-2026-04-28: reschedule 2026-05-03 18:00\n")
               "2026-04-28"
               2)))
    (should-not (string-match-p "17:00[.]+ Yoga" text))
    (should-not (string-match-p "18:00[.]+ Yoga" text))
    (should-not (string-match-p "Yoga" text))))

(ert-deftest mediant-org-agenda-test-non-recurring-entries-are-untouched ()
  (let ((text (mediant-org-agenda-test--agenda-text
               (mediant-org-agenda-test--active-event
                "One-off"
                ":EXCEPTION-2026-04-28: cancelled\n:EXCEPTION-NOTE-2026-04-28: Hidden note\n"
                "<2026-04-28 Tue 17:00>")
               "2026-04-28"
               1)))
    (should (string-match-p "17:00[.]+ One-off" text))
    (should-not (string-match-p "Hidden note" text))))

(ert-deftest mediant-org-agenda-test-cancelled-with-note-suppresses-both ()
  (let ((text (mediant-org-agenda-test--agenda-text
               (mediant-org-agenda-test--active-event
                "Yoga"
                ":EXCEPTION-2026-04-28: cancelled\n:EXCEPTION-NOTE-2026-04-28: Bring water\n")
               "2026-04-20"
               10)))
    (should (= 1 (mediant-org-agenda-test--count-matches "17:00[.]+ Yoga" text)))
    (should-not (string-match-p "Bring water" text))
    (should-not (string-match-p "↪" text))))

(ert-deftest mediant-org-agenda-test-shift-across-midnight-negative-moves-to-prev-agenda-day ()
  (let ((text (mediant-org-agenda-test--agenda-text
               (mediant-org-agenda-test--active-event
                "Early Yoga"
                ":EXCEPTION-2026-04-28: shift -1h\n"
                "<2026-04-21 Tue 00:30 +1w>")
               "2026-04-27"
               2)))
    (should (string-match-p "Monday.*27 April 2026" text))
    (should-not (string-match-p "00:30[.]+ Early Yoga" text))
    (should (string-match-p "23:30[.]+ Early Yoga" text))
    (should (string-match-p "↪" text))))

(ert-deftest mediant-org-agenda-test-shift-same-day-replaces-original ()
  (let ((text (mediant-org-agenda-test--agenda-text
               (mediant-org-agenda-test--active-event
                "Yoga"
                ":EXCEPTION-2026-04-28: shift +30m\n")
               "2026-04-28"
               1)))
    (should (= 1 (mediant-org-agenda-test--count-matches "Yoga" text)))
    (should-not (string-match-p "17:00[.]+ Yoga" text))
    (should (string-match-p "↪ .*17:30[.]+ Yoga" text))))

(ert-deftest mediant-org-agenda-test-series-until-wins-over-later-exception ()
  (let ((text (mediant-org-agenda-test--agenda-text
               (mediant-org-agenda-test--active-event
                "Yoga"
                ":SERIES-UNTIL: 2026-04-28\n:EXCEPTION-2026-04-28: reschedule 2026-05-05 18:00\n")
               "2026-04-20"
               20)))
    (should (= 1 (mediant-org-agenda-test--count-matches "17:00[.]+ Yoga" text)))
    (should (string-match-p "Tuesday    21 April 2026" text))
    (should-not (string-match-p "18:00[.]+ Yoga" text))
    (should-not (string-match-p "↪" text))))

(ert-deftest mediant-org-agenda-test-invalid-exception-values-are-ignored ()
  (let ((text (mediant-org-agenda-test--agenda-text
               (mediant-org-agenda-test--active-event
                "Yoga"
                ":EXCEPTION-2026-04-28: nonsense please\n")
               "2026-04-28"
               1)))
    (should (string-match-p "17:00[.]+ Yoga" text))
    (should-not (string-match-p "↪" text))))

(ert-deftest mediant-org-agenda-test-orphan-time-grid-is-removed ()
  (with-temp-buffer
    (let ((orphan-header (mediant-org-agenda-test--insert-agenda-line
                          "Tuesday    28 April 2026"))
          (orphan-grid (mediant-org-agenda-test--insert-agenda-line
                        "agenda       ORPHAN-GRID"))
          (kept-header (mediant-org-agenda-test--insert-agenda-line
                        "Wednesday  29 April 2026"))
          (kept-grid (mediant-org-agenda-test--insert-agenda-line
                      "agenda       KEPT-GRID"))
          (kept-event (mediant-org-agenda-test--insert-agenda-line
                       "  17:00...... Yoga")))
      (put-text-property orphan-header (1+ orphan-header) 'org-agenda-date-header t)
      (put-text-property (+ orphan-grid 13) (+ orphan-grid 24) 'time-of-day 1700)
      (put-text-property kept-header (1+ kept-header) 'org-agenda-date-header t)
      (put-text-property (+ kept-grid 13) (+ kept-grid 22) 'time-of-day 1700)
      (put-text-property (+ kept-event 2) (+ kept-event 7) 'time-of-day 1700)
      (put-text-property (+ kept-event 2) (+ kept-event 3) 'org-marker (point-marker))
      (mediant-org-agenda--clean-orphan-grid)
      (should-not (string-match-p "ORPHAN-GRID" (buffer-string)))
      (should (string-match-p "KEPT-GRID" (buffer-string)))
      (should (string-match-p "17:00[.]+ Yoga" (buffer-string))))))


(defconst mediant-org-agenda-test--rules
  (expand-file-name "../test/rrule.json" (file-name-directory load-file-name)))

(ert-deftest mediant-org-agenda-test-shared-rules ()
  (with-temp-buffer
    (insert-file-contents mediant-org-agenda-test--rules)
    (goto-char (point-min))
    (dolist (row (json-parse-buffer :array-type 'list :null-object nil))
      (pcase-let* ((`(,raw ,start ,from ,to ,expected) row)
                   (rule (mediant-org-agenda--parse-rule raw)))
        (if (not start) (should-not rule)
          (should rule)
          (should (equal expected
                         (cl-loop for day from (mediant-org-agenda--iso-to-abs from)
                                  to (mediant-org-agenda--iso-to-abs to)
                                  when (mediant-org-agenda--rule-match rule (mediant-org-agenda--iso-to-abs start) day)
                                  collect (mediant-org-agenda--abs-to-iso day)))))))))

(ert-deftest mediant-org-agenda-test-rrule-moves ()
  (let ((source (mediant-org-agenda-test--active-event
                 "Review" ":RRULE: FREQ=MONTHLY;BYDAY=-1FR\n:EXCEPTION-2027-01-29: reschedule 2027-04-01 13:00\n:EXCEPTION-NOTE-2027-01-29: Notes\n:EXCEPTION-2027-02-26: cancelled\n:EXCEPTION-2027-02-27: reschedule 2027-04-01\n:SERIES-UNTIL: 2027-03-26\n" "<2027-01-29 Fri 15:00-16:00>")))
    (dolist (day '("2027-01-29" "2027-02-26" "2027-03-26"))
      (should-not (string-match-p "Review" (mediant-org-agenda-test--agenda-text source day 1))))
    (let ((text (mediant-org-agenda-test--agenda-text source "2027-04-01" 1)))
      (should (= 1 (mediant-org-agenda-test--count-matches "Review" text)))
      (should (string-match-p "13:00-14:00.*Review.*\n.*Notes" text)))))

(ert-deftest mediant-org-agenda-test-scoped-rrule ()
  (let* ((source (mediant-org-agenda-test--active-event
                  "Visit" ":M1-TEXT_2027-01-01_0900___-RRULE: FREQ=WEEKLY;BYDAY=MO\n:M2-TEXT_2027-01-01_0900___-RRULE: FREQ=WEEKLY;BYDAY=TU\n:M2-TEXT_2027-01-01_0900___-EXCEPTION-NOTE-2027-01-05: Later\n"
                  "<2027-01-01 09:00> and <2027-01-01 09:00>"))
         (text (mediant-org-agenda-test--agenda-text source "2027-01-01" 6)))
    (should (= 2 (mediant-org-agenda-test--count-matches "Visit" text)))
    (should (string-match-p "Later" text))))

(ert-deftest mediant-org-agenda-test-rrule-annual ()
  (let ((system-time-locale "nb_NO")
        (source (mediant-org-agenda-test--active-event
                 "Year" ":RRULE: FREQ=YEARLY;BYDAY=-1FR\n:SHOW-YEARS: t\n" "<2020-12-25>")))
    (should (string-match-p "Year (7 år)" (mediant-org-agenda-test--agenda-text source "2027-12-31" 1)))))

(ert-deftest mediant-org-agenda-test-rrule-scope-guards ()
  (let* ((source (concat
                  (mediant-org-agenda-test--active-event "TODO Task" ":RRULE: FREQ=DAILY\n" "<2027-01-01>")
                  (mediant-org-agenda-test--active-event "Conflict" ":RRULE: FREQ=DAILY\n" "<2027-01-01 +1w>")
                  (mediant-org-agenda-test--active-event "Invalid" ":RRULE: FREQ=DAILY;COUNT=2\n" "<2027-01-01>")
                  (mediant-org-agenda-test--active-event "Duplicate" ":RRULE: FREQ=DAILY\n:RRULE: FREQ=DAILY\n" "<2027-01-01>")
                  (mediant-org-agenda-test--active-event "Ambiguous" ":RRULE: FREQ=DAILY\n" "<2027-01-01> and <2027-01-03>")))
         (text (mediant-org-agenda-test--agenda-text source "2027-01-02" 1)))
    (should (string-match-p "Task" text))
    (dolist (title '("Conflict" "Invalid" "Duplicate" "Ambiguous"))
      (should-not (string-match-p title text)))))

(ert-deftest mediant-org-agenda-completion-keeps-events ()
  (unwind-protect
      (progn
        (mediant-org-agenda-mode 1)
        (dolist (plan '("" "SCHEDULED: <2027-01-01 Fri> DEADLINE: <2027-01-02 Sat +1w>\n"))
          (with-temp-buffer
            (insert "* TODO Concert\n" plan "<2027-01-03 Sun +1w>\n")
            (org-mode)
            (goto-char 1)
            (org-todo "DONE")
            (should (string-match-p (regexp-quote "<2027-01-03 Sun +1w>") (buffer-string)))
            (if (equal plan "")
                (should (equal "DONE" (org-get-todo-state)))
              (should (equal "TODO" (org-get-todo-state)))
              (should (string-match-p "SCHEDULED: <2027-01-01 Fri> DEADLINE: <2027-01-09" (buffer-string)))))))
    (mediant-org-agenda-mode -1)))

(ert-deftest mediant-properties-mixed-planning-and-event-rules ()
  (with-temp-buffer
    (insert "* TODO Concert\nSCHEDULED: <2027-01-01 Fri>\n<2027-01-02 Sat 19:00>\n")
    (org-mode)
    (goto-char 1)
    (mediant-set-rrule "FREQ=WEEKLY;BYDAY=FR")
    (search-forward "19:00")
    (should-not (mediant-property-get "RRULE"))
    (mediant-set-rrule "FREQ=WEEKLY;BYDAY=SA")
    (should (equal (mediant-property-get "RRULE") "FREQ=WEEKLY;BYDAY=SA"))
    (should (string-match-p ":M1-TEXT_2027-01-02_1900___-RRULE:" (buffer-string)))
    (goto-char 1)
    (should (equal (mediant-property-get "RRULE") "FREQ=WEEKLY;BYDAY=FR"))))

(ert-deftest mediant-checklists-on-advancement ()
  (unwind-protect
      (progn
        (mediant-org-agenda-mode 1)
        (dolist (plan '("SCHEDULED: <2026-12-20 Sun 09:00 +1w>"
                        "DEADLINE: <2026-12-20 Sun>\n:PROPERTIES:\n:RRULE: FREQ=WEEKLY\n:END:"))
          (with-temp-buffer
            (insert "* TODO Review [1/2]\n" plan "\n- [-] Inbox [50%]\n  - [x] Mail\n  - [ ] Files\n- [X] Calendar\n"
                    "#+begin_src text\n- [X] example\n#+end_src\n** TODO Child [1/1]\n- [X] Child\n")
            (org-mode)
            (goto-char 1)
            (org-todo "DONE")
            (should (search-forward "2026-12-27" nil t))
            (goto-char 1)
            (should (search-forward "TODO Review [0/2]" nil t))
            (should (search-forward "- [ ] Inbox [0%]\n  - [ ] Mail\n  - [ ] Files\n- [ ] Calendar" nil t))
            (should (search-forward "- [X] example\n#+end_src\n** TODO Child [1/1]\n- [X] Child" nil t)))))
    (mediant-org-agenda-mode -1)))

(ert-deftest mediant-checklists-on-skip ()
  (dolist (plan '("SCHEDULED: <2026-12-20 Sun +1w>"
                  "DEADLINE: <2026-12-20 Sun>\n:PROPERTIES:\n:RRULE: FREQ=WEEKLY\n:END:"))
    (with-temp-buffer
      (insert "* TODO Review [100%]\n" plan "\n<2026-12-20 Sun 09:00 +1w>\n- [X] Mail\n")
      (org-mode)
      (goto-char 1)
      (search-forward "09:00")
      (mediant-set-exception "2026-12-20" "cancelled")
      (goto-char 1)
      (search-forward "2026-12-20")
      (mediant-set-exception "2027-01-03" "cancelled")
      (should (string-match-p (regexp-quote "- [X] Mail") (buffer-string)))
      (mediant-set-exception "2026-12-20" "cancelled")
      (should (string-match-p (regexp-quote "Review [0%]") (buffer-string)))
      (search-forward "- [ ] Mail")
      (replace-match "- [X] Mail" t t)
      (goto-char 1)
      (search-forward "2026-12-20")
      (mediant-set-exception "2026-12-27" "cancelled")
      (should (search-forward "- [ ] Mail" nil t)))))

(ert-deftest mediant-checklists-preserve-progress-on-restore-and-cancellation ()
  (unwind-protect
      (progn
        (mediant-org-agenda-mode 1)
        (with-temp-buffer
          (insert "#+TODO: TODO NEXT | DONE CANCELLED\n"
                  "* TODO Review [1/1]\nSCHEDULED: <2026-12-20 Sun +1w>\n"
                  ":PROPERTIES:\n:EXCEPTION-2026-12-20: cancelled\n:END:\n- [X] Mail\n")
          (org-mode)
          (goto-char 1)
          (forward-line)
          (mediant-set-exception "2026-12-20" nil)
          (org-todo "NEXT")
          (org-schedule nil "2026-12-21")
          (org-todo "CANCELLED")
          (goto-char 1)
          (should (search-forward "CANCELLED Review [1/1]" nil t))
          (should (search-forward "2026-12-21" nil t))
          (should (search-forward "- [X] Mail" nil t))))
    (mediant-org-agenda-mode -1)))

(ert-deftest mediant-checklists-without-advancement ()
  (unwind-protect
      (progn
        (mediant-org-agenda-mode 1)
        (dolist (plan '("" "<2026-12-20 Sun +1w>"
                        "DEADLINE: <2026-12-20 Sun>\n:PROPERTIES:\n:RRULE: FREQ=WEEKLY\n:SERIES-UNTIL: 2026-12-27\n:END:"))
          (with-temp-buffer
            (insert "* TODO Review [1/1]\n" plan "\n- [X] Mail\n")
            (org-mode)
            (goto-char 1)
            (org-todo "DONE")
            (should (search-forward "- [X] Mail" nil t)))))
    (mediant-org-agenda-mode -1)))

(ert-deftest mediant-org-agenda-mixed-repeaters ()
  (unwind-protect
      (progn
        (mediant-org-agenda-mode 1)
        (with-temp-buffer
          (insert "* TODO Concert\nSCHEDULED: <2027-01-01 Fri>\n:PROPERTIES:\n"
                  ":RRULE: FREQ=WEEKLY;BYDAY=FR\n"
                  ":M1-SCHEDULED_2027-01-01____-EXCEPTION-2027-01-01: cancelled\n"
                  ":END:\n<2027-01-01 Fri 19:00 +1w>\n")
          (org-mode)
          (goto-char 1)
          (org-todo "DONE")
          (should (equal "TODO" (org-get-todo-state)))
          (should (string-match-p "SCHEDULED: <2027-01-15" (buffer-string)))
          (should (string-match-p ":M1-SCHEDULED_2027-01-15____-EXCEPTION-2027-01-01:" (buffer-string)))
          (should (string-match-p (regexp-quote "<2027-01-01 Fri 19:00 +1w>") (buffer-string)))))
    (mediant-org-agenda-mode -1)))

(ert-deftest mediant-org-agenda-someday-keywords ()
  (unwind-protect
      (progn
        (mediant-org-agenda-mode 1)
        (dolist (keyword '("SOMEDAY" "MAYBE" "SOMEDAY/MAYBE"))
          (with-temp-buffer
            (insert "#+TODO: NEXT TODO WAITING SOMEDAY/MAYBE MAYBE SOMEDAY | DONE CANCELLED\n"
                    "* " keyword " Report\nDEADLINE: <2027-01-29 Fri>\n"
                    ":PROPERTIES:\n:RRULE: FREQ=WEEKLY\n:END:\n")
            (org-mode)
            (goto-char (point-min))
            (forward-line)
            (should (equal keyword (org-get-todo-state)))
            (org-todo "DONE")
            (should (equal keyword (org-get-todo-state)))
            (should (string-match-p "<2027-02-05 Fri>" (buffer-string))))))
    (mediant-org-agenda-mode -1)))

(ert-deftest mediant-org-agenda-task-rules ()
  (unwind-protect
      (progn
        (mediant-org-agenda-mode 1)
        (with-temp-buffer
          (insert "#+TODO: NEXT TODO | DONE CANCELLED\n* NEXT Report\n"
                  "DEADLINE: <2027-01-29 Fri 09:00-10:00>\n:PROPERTIES:\n"
                  ":RRULE: FREQ=MONTHLY;BYDAY=-1FR\n:SERIES-UNTIL: 2027-03-26\n:END:\n")
          (org-mode)
          (goto-char (point-min))
          (forward-line)
          (org-todo "DONE")
          (should (equal "NEXT" (org-get-todo-state)))
          (should (string-match-p "<2027-02-26 Fri 09:00-10:00>" (buffer-string)))
          (org-todo "DONE")
          (should (equal "DONE" (org-get-todo-state)))
          (should-not (string-match-p "<2027-03" (buffer-string))))
        (with-temp-buffer
          (insert "* TODO Plants\nSCHEDULED: <2026-04-20 Mon>\n:PROPERTIES:\n"
                  ":RRULE: FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH\n:RRULE-MODE: skip\n:END:\n")
          (org-mode)
          (goto-char 1)
          (cl-letf (((symbol-function 'calendar-current-date) (lambda (&rest _) '(5 12 2026))))
            (org-todo "DONE"))
          (should (equal "TODO" (org-get-todo-state)))
          (should (string-match-p "<2026-05-18 Mon>" (buffer-string)))))
    (mediant-org-agenda-mode -1)))

(ert-deftest mediant-org-agenda-task-rule-guards ()
  (unwind-protect
      (progn
        (mediant-org-agenda-mode 1)
        (dolist (dates '("SCHEDULED: <2027-01-01> DEADLINE: <2027-01-08>"
                         "<2027-01-01>" ""))
          (with-temp-buffer
            (insert "* TODO Review\n" dates "\n:PROPERTIES:\n:RRULE: FREQ=DAILY\n:END:\n")
            (org-mode)
            (goto-char 1)
            (org-todo "DONE")
            (should (equal "DONE" (org-get-todo-state)))
            (should (string-match-p (regexp-quote dates) (buffer-string)))))
        (with-temp-buffer
          (insert "* TODO Review\nDEADLINE: <2027-01-01 Fri +1w>\n"
                  ":PROPERTIES:\n:RRULE: FREQ=DAILY\n:END:\n")
          (org-mode)
          (goto-char 1)
          (org-todo "DONE")
          (should (equal "TODO" (org-get-todo-state)))
          (should (string-match-p "<2027-01-08" (buffer-string)))))
    (mediant-org-agenda-mode -1)))

(ert-deftest mediant-properties-task-roundtrip ()
  (with-temp-buffer
    (insert "* TODO Report\nDEADLINE: <2027-01-29 Fri>\nBody\n** Child\n")
    (org-mode)
    (goto-char 1)
    (mediant-set-rrule "FREQ=MONTHLY;BYDAY=-1FR")
    (mediant-toggle-skip-missed)
    (mediant-set-series-until "2028-01-01")
    (should (equal "skip" (org-entry-get nil "RRULE-MODE")))
    (should (equal "2028-01-01" (mediant-property-get "series-until")))
    (should (equal "FREQ=MONTHLY;BYDAY=-1FR" (org-entry-get nil "RRULE")))
    (should (string-match-p "Fri>\n:PROPERTIES:" (buffer-string)))
    (mediant-toggle-skip-missed)
    (should-not (mediant-property-get "RRULE-MODE"))
    (mediant-toggle-skip-missed)
    (mediant-set-series-until nil)
    (mediant-set-rrule "")
    (should-not (mediant-property-get "RRULE"))
    (should-not (mediant-property-get "RRULE-MODE"))
    (should-not (mediant-property-get "SERIES-UNTIL"))
    (should (string-suffix-p "Body\n** Child\n" (buffer-string)))))

(ert-deftest mediant-properties-independent-overrides-and-notes ()
  (with-temp-buffer
    (insert "* Class\n:PROPERTIES:\n:KEEP: original\n:END:\n<2027-01-01 Fri +1y>\n")
    (org-mode)
    (goto-char 1)
    (mediant-toggle-show-years)
    (should (equal "t" (mediant-property-get "SHOW-YEARS")))
    (mediant-toggle-show-years)
    (should-not (mediant-property-get "SHOW-YEARS"))
    (mediant-set-occurrence-note "2028-01-01" "Bring keys")
    (dolist (value '("cancelled" "shift +45m" "reschedule 2028-01-02 11:00-12:00"))
      (mediant-set-exception "2028-01-01" value)
      (should (equal value (mediant-property-get "EXCEPTION-2028-01-01"))))
    (cl-letf (((symbol-function 'org-read-date) (lambda (&rest _) "2028-01-01"))
              ((symbol-function 'completing-read) (lambda (&rest _) "Restore")))
      (call-interactively #'mediant-set-exception))
    (should-not (mediant-property-get "EXCEPTION-2028-01-01"))
    (should (equal "Bring keys" (mediant-property-get "EXCEPTION-NOTE-2028-01-01")))
    (mediant-set-occurrence-note "2028-01-01" "")
    (should (equal "original" (org-entry-get nil "KEEP")))))

(ert-deftest mediant-properties-scope-and-mask ()
  (with-temp-buffer
    (insert "* Class\n:PROPERTIES:\n:EXCEPTION-2027-01-01: cancelled\n:END:\n"
            "<2027-01-01 Fri +1w>\n<2027-01-01 Fri +1w>\n")
    (org-mode)
    (goto-char 1)
    (should-error (mediant-set-exception "2027-01-01" nil) :type 'user-error)
    (forward-line 4)
    (let ((first (point-marker)))
      (forward-line 1)
      (forward-char 5)
      (mediant-set-exception "2027-01-01" nil)
      (should-not (mediant-property-get "EXCEPTION-2027-01-01"))
      (should (equal "cancelled" (mediant-property-get "EXCEPTION-2027-01-01" first)))
      (mediant-set-occurrence-note "2027-01-01" "Second")
      (should (string-match-p (regexp-quote ":M2-TEXT_2027-01-01____+1W-EXCEPTION-NOTE-2027-01-01: Second")
                              (buffer-string))))))

(ert-deftest mediant-properties-scoped-rules ()
  (with-temp-buffer
    (insert "* Events\n<2027-01-01 Fri> and <2027-01-02 Sat>\n")
    (org-mode)
    (goto-char 1)
    (should-error (mediant-set-rrule "FREQ=DAILY") :type 'user-error)
    (search-forward "2027-01-02")
    (mediant-set-rrule "FREQ=WEEKLY;BYDAY=SA")
    (should (equal "FREQ=WEEKLY;BYDAY=SA" (mediant-property-get "RRULE")))
    (should (string-match-p ":M1-TEXT_2027-01-02____-RRULE:" (buffer-string)))
    (mediant-set-rrule nil)
    (should-not (mediant-property-get "RRULE"))))

(ert-deftest mediant-properties-legacy-and-validation ()
  (with-temp-buffer
    (insert "* Class\n<2027-01-01 Fri +1w>\n:PROPERTIES:\n:SERIES-UNTIL: 2027-04-01\n:END:\n")
    (org-mode)
    (goto-char 1)
    (mediant-set-series-until "2027-05-01")
    (should (equal "2027-05-01" (mediant-property-get "SERIES-UNTIL")))
    (let ((before (buffer-string)))
      (should-error (mediant-set-series-until "2027-02-29") :type 'user-error)
      (should-error (mediant-set-rrule "FREQ=DAILY") :type 'user-error)
      (should-error (mediant-set-rrule "FREQ=DAILY;COUNT=3") :type 'user-error)
      (should-error (mediant-property-set "KEEP" nil) :type 'user-error)
      (should-error (mediant-set-occurrence-note "2027-01-01" "Note\n:KEEP: y") :type 'user-error)
      (dolist (value '("shift +0m" "reschedule 2027-01-01 24:30" "reschedule 2027-01-01 10:30-09:00"))
        (should-error (mediant-set-exception "2027-01-01" value) :type 'user-error))
      (should (equal before (buffer-string))))
    (mediant-set-series-until nil)
    (should-not (mediant-property-get "SERIES-UNTIL"))))

(ert-deftest mediant-properties-edit-moved-agenda-item ()
  (let* ((source "* Class\n:PROPERTIES:\n:EXCEPTION-2027-01-01: shift +1d\n:END:\n<2027-01-01 Fri 09:00 +1w>\n")
         (file (make-temp-file "mediant-properties" nil ".org" source))
         (org-agenda-files (list file))
         (org-agenda-use-time-grid nil)
         (org-agenda-show-all-dates t))
    (unwind-protect
        (progn
          (mediant-org-agenda-mode 1)
          (org-agenda-list nil "2027-01-01" 3)
          (with-current-buffer org-agenda-buffer-name
            (goto-char (point-min))
            (search-forward "Class")
            (should (equal "2027-01-01" (mediant-org-agenda--line-property 'mediant-base)))
            (cl-letf (((symbol-function 'org-read-date) (lambda (&rest args) (nth 5 args)))
                      ((symbol-function 'read-string) (lambda (&rest _) "Bring keys")))
              (call-interactively #'mediant-set-occurrence-note)))
          (with-current-buffer (find-buffer-visiting file)
            (goto-char (point-min))
            (should (equal "Bring keys" (org-entry-get nil "EXCEPTION-NOTE-2027-01-01")))
            (should-not (org-entry-get nil "EXCEPTION-NOTE-2027-01-02"))))
      (mediant-org-agenda-mode -1)
      (when (get-buffer org-agenda-buffer-name) (kill-buffer org-agenda-buffer-name))
      (when-let* ((buffer (find-buffer-visiting file)))
        (with-current-buffer buffer (set-buffer-modified-p nil))
        (kill-buffer buffer))
      (delete-file file))))

(ert-deftest mediant-rrule-guided-patterns ()
  (dolist (example '(("Weekly on selected days" 2 ("Monday" "Thursday")
                      "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH")
                     ("Monthly by weekday" 1 "Last" "Friday" "FREQ=MONTHLY;BYDAY=-1FR")
                     ("Monthly on selected dates" 1 ("1" "15") "FREQ=MONTHLY;BYMONTHDAY=1,15")
                     ("Monthly on selected dates" 1 ("Last") "FREQ=MONTHLY;BYMONTHDAY=-1")
                     ("Yearly" 1 "FREQ=YEARLY")))
    (with-temp-buffer
      (insert "* TODO Report\nDEADLINE: <2027-01-01 Fri>\n")
      (org-mode)
      (goto-char 1)
      (let* ((answers example)
             (read-answer (lambda (&rest _) (pop answers))))
        (cl-letf (((symbol-function 'completing-read) read-answer)
                  ((symbol-function 'completing-read-multiple) read-answer)
                  ((symbol-function 'read-number) read-answer))
          (call-interactively #'mediant-set-rrule))
        (should (equal (mediant-property-get "RRULE") (car answers)))
        (should (mediant-org-agenda--parse-rule (car answers)))))))

(ert-deftest mediant-rrule-guided-edit-and-remove ()
  (with-temp-buffer
    (insert "* TODO Report\nSCHEDULED: <2027-01-01 Fri>\n"
            ":PROPERTIES:\n:RRULE: byday=MO,TH;interval=3;freq=weekly\n:RRULE-MODE: skip\n:END:\n")
    (org-mode)
    (goto-char 1)
    (let ((original (buffer-string)))
      (cl-letf (((symbol-function 'completing-read) (lambda (&rest args) (nth 6 args)))
                ((symbol-function 'read-number) (lambda (_prompt default) default))
                ((symbol-function 'completing-read-multiple)
                 (lambda (&rest args)
                   (should (equal "Monday,Thursday" (nth 4 args)))
                   '("Monday" "Thursday"))))
        (call-interactively #'mediant-set-rrule))
      (should (equal original (buffer-string)))
      (cl-letf (((symbol-function 'completing-read) (lambda (&rest _) "Monthly by weekday"))
                ((symbol-function 'read-number) (lambda (&rest _) (signal 'quit nil))))
        (should (eq 'cancelled (condition-case nil (call-interactively #'mediant-set-rrule)
                                 (quit 'cancelled)))))
      (should (equal original (buffer-string))))
    (cl-letf (((symbol-function 'completing-read) (lambda (&rest _) "Remove rule")))
      (call-interactively #'mediant-set-rrule))
    (should-not (mediant-property-get "RRULE"))
    (should-not (mediant-property-get "RRULE-MODE"))))

(ert-deftest mediant-rrule-guided-custom-and-text-retry ()
  (with-temp-buffer
    (insert "* Event\n<2027-01-01 Fri>\n")
    (org-mode)
    (goto-char 1)
    (let ((original "FREQ=YEARLY;BYMONTH=1,3;BYDAY=1FR"))
      (mediant-set-rrule original)
      (cl-letf (((symbol-function 'completing-read) (lambda (&rest args) (nth 6 args))))
        (call-interactively #'mediant-set-rrule))
      (should (equal original (mediant-property-get "RRULE")))
      (let ((current-prefix-arg '(4)) (inputs '("FREQ=INVALID" "FREQ=DAILY")) seen)
        (cl-letf (((symbol-function 'read-string)
                   (lambda (_prompt initial &rest _) (push initial seen) (pop inputs))))
          (call-interactively #'mediant-set-rrule))
        (should (equal seen (list "FREQ=INVALID" original)))
        (should (equal "FREQ=DAILY" (mediant-property-get "RRULE")))))))

(ert-deftest mediant-task-exceptions-interactive-skip-and-move ()
  (unwind-protect
      (with-temp-buffer
        (mediant-org-agenda-mode 1)
        (insert "* TODO Water\nSCHEDULED: <2027-01-04 Mon 09:00-10:00>\n"
                ":PROPERTIES:\n:RRULE: FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH\n:END:\n")
        (org-mode)
        (goto-char 1)
        (let ((actions '("Skip" "Reschedule")) defaults)
          (cl-letf (((symbol-function 'completing-read) (lambda (&rest _) (pop actions)))
                    ((symbol-function 'org-read-date)
                     (lambda (&rest args)
                       (if (nth 5 args) (car (push (nth 5 args) defaults)) "2027-01-08")))
                    ((symbol-function 'read-string) (lambda (&rest _) "17:00")))
            (call-interactively #'mediant-set-exception)
            (call-interactively #'mediant-set-exception))
          (should (equal defaults '("2027-01-07" "2027-01-04"))))
        (should (equal "cancelled" (mediant-property-get "EXCEPTION-2027-01-04")))
        (should (equal "reschedule 2027-01-08 17:00" (mediant-property-get "EXCEPTION-2027-01-07")))
        (mediant-set-occurrence-note "2027-01-07" "Bring keys")
        (mediant-set-exception "2027-01-18" "cancelled")
        (org-todo "DONE")
        (should (equal (org-get-todo-state) "TODO"))
        (should (string-match-p "<2027-01-21 Thu 09:00-10:00>" (buffer-string))))
    (mediant-org-agenda-mode -1)))

(ert-deftest mediant-task-exceptions-agenda ()
  (let* ((source (concat "* TODO Water\nSCHEDULED: <2027-01-04 Mon 09:00-10:00>\n"
                         ":PROPERTIES:\n:RRULE: FREQ=WEEKLY;BYDAY=MO,TH\n"
                         ":EXCEPTION-2027-01-04: cancelled\n"
                         ":EXCEPTION-2027-01-07: reschedule 2027-01-08 17:00\n"
                         ":EXCEPTION-NOTE-2027-01-07: Bring keys\n:END:\n"
                         "* TODO Report\nDEADLINE: <2027-01-04 Mon 09:00-10:00 -2d>\n"
                         ":PROPERTIES:\n:RRULE: FREQ=WEEKLY;BYDAY=MO,TH\n"
                         ":EXCEPTION-2027-01-04: shift +1d\n:END:\n"))
         (text (mediant-org-agenda-test--agenda-text source "2027-01-04" 7)))
    (should (= 1 (mediant-org-agenda-test--count-matches "Water" text)))
    (should (= 1 (mediant-org-agenda-test--count-matches "Report" text)))
    (should (string-match-p "17:00-18:00.*Water\n.*Bring keys" text))
    (should (string-match-p "9:00-10:00.*Report" text))
    (should-not (string-match-p "Water\\|Report" (mediant-org-agenda-test--agenda-text source "2027-01-04" 1)))))

(ert-deftest mediant-task-projection-safe-during-save ()
  (let* ((source "* TODO Testgreie
 SCHEDULED: <2026-12-16 on.>
 :PROPERTIES:
 :RRULE: FREQ=WEEKLY;INTERVAL=3;BYDAY=MO,SU
 :EXCEPTION-2026-12-16: cancelled
 :END:
* DONE Other
 DEADLINE: <2026-12-18 fre.>
")
         (file (make-temp-file "mediant-save" nil ".org" source))
         (org-agenda-files (list file))
         ;; Count the projected slot once even when today falls later in this week.
         (org-scheduled-past-days 0)
         (org-agenda-start-on-weekday nil)
         (format-item (symbol-function 'org-agenda-format-item))
         projected)
    (unwind-protect
        (progn
          (mediant-org-agenda-mode 1)
          (cl-letf (((symbol-function 'org-agenda-format-item)
                     (lambda (&rest args)
                       (when (and (not (eq (current-buffer) (get-file-buffer file)))
                                  (save-excursion
                                    (goto-char (point-min))
                                    (search-forward "SCHEDULED: <2026-12-20>" nil t)))
                         (setq projected t)
                         (save-some-buffers t (lambda () (equal buffer-file-name file))))
                       (apply format-item args))))
            (org-agenda-list nil "2026-12-16" 7))
          (should projected)
          (should (equal source (with-temp-buffer (insert-file-contents file) (buffer-string))))
          (with-current-buffer (get-file-buffer file)
            (should (equal source (buffer-string))))
          (with-current-buffer org-agenda-buffer-name
            (should (= 1 (mediant-org-agenda-test--count-matches "Testgreie" (buffer-string))))))
      (mediant-org-agenda-mode -1)
      (when (get-buffer org-agenda-buffer-name) (kill-buffer org-agenda-buffer-name))
      (when (get-file-buffer file) (kill-buffer (get-file-buffer file)))
      (delete-file file))))

(provide 'mediant-org-agenda-test)

;;; mediant-org-agenda-test.el ends here
