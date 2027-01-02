;;; mediant-test.el --- Source navigation tests -*- lexical-binding: t; -*-

(require 'ert)
(require 'json)
(require 'mediant)
(require 'mediant-semantics-test)

(defconst mediant-test--cases
  (let ((path (expand-file-name "../test/source-locations.json"
                                (file-name-directory (or load-file-name buffer-file-name))))
        (json-array-type 'list)
        (json-object-type 'alist))
    (json-read-file path)))

(ert-deftest mediant-source-locations ()
  (dolist (fixture mediant-test--cases)
    (ert-info ((alist-get 'name fixture))
      (with-temp-buffer
        (insert (alist-get 'source fixture))
        (org-mode)
        (let ((stamps (mediant--stored-dates (mediant--source-entries)))
              (rows (alist-get 'rows fixture)))
          (should (= (length stamps) (length rows)))
          (cl-mapc
           (lambda (stamp row)
             ;; Fixtures use zero-based Unicode characters, end exclusive.
             (should (= (1- (mediant--stamp-heading stamp)) (alist-get 'heading row)))
             (should (= (1- (mediant--stamp-start stamp)) (alist-get 'start row)))
             (should (= (1- (mediant--stamp-end stamp)) (alist-get 'end row)))
             (should (equal (symbol-name (mediant--stamp-kind stamp)) (alist-get 'kind row)))
             (should (equal (mediant--stamp-raw stamp)
                            (buffer-substring-no-properties (mediant--stamp-start stamp)
                                                            (mediant--stamp-end stamp)))))
           stamps rows))))))

(ert-deftest mediant-inert-and-narrowed-source ()
  (with-temp-buffer
    (insert "* COMMENT Hidden\n** Child\n<2026-12-20>\n* Visible\n"
            "[2026-12-21] =<2026-12-22>=\n#+begin_src text\n<2026-12-23>\n#+end_src\n"
            "<2026-12-24>--<2026-12-26>\n")
    (org-mode)
    (narrow-to-region 1 10)
    (goto-char 4)
    (should (equal (mapcar #'mediant--stamp-raw (mediant--stored-dates (mediant--source-entries)))
                   '("<2026-12-24>--<2026-12-26>")))
    (should (= (point) 4))
    (should (= (point-max) 10))))

(ert-deftest mediant-visit-identical-stamps-and-refresh ()
  (skip-when (get-buffer "*Mediant*"))
  (cl-letf (((symbol-function 'mediant--today)
             (lambda () (calendar-absolute-from-gregorian '(12 28 2026)))))
    (save-window-excursion
      (with-temp-buffer
        (let ((source (current-buffer))
              (text (alist-get 'source (car mediant-test--cases))))
          (insert text)
          (org-mode)
          (unwind-protect
              (progn
                (mediant)
                (should buffer-read-only)
                (should (eq (key-binding (kbd "RET")) #'mediant-visit))
                (let ((view (current-buffer)))
                  (mediant-visit)
                  (should (eq (current-buffer) source))
                  (should (= (point) 20))
                  (pop-to-buffer view)
                  (forward-line 1)
                  (mediant-visit)
                  (should (= (point) 49))
                  (should (equal (buffer-string) text))
                  (goto-char (point-min))
                  (insert "\n")
                  (pop-to-buffer view)
                  (should-error (mediant-visit) :type 'user-error)
                  (mediant-refresh)
                  (forward-line 1)
                  (mediant-visit)
                  (should (= (point) 50))))
            (when (get-buffer "*Mediant*") (kill-buffer "*Mediant*"))))))))

(ert-deftest mediant-protect-unrelated-buffer ()
  (with-temp-buffer
    (rename-buffer "*Mediant*")
    (insert "Keep this text")
    (with-temp-buffer
      (org-mode)
      (should-error (mediant) :type 'user-error))
    (should (equal (buffer-string) "Keep this text"))))

(ert-deftest mediant-week-boundaries-and-order ()
  (with-temp-buffer
    (insert "* Late\n<2026-12-28 15:00-16:00>\n* Early\n<2026-12-28 08:00>\n"
            "* Task\nSCHEDULED: <2026-12-28>\n* Range\n<2026-12-27>--<2026-12-29>\n"
            "* Last\nDEADLINE: <2027-01-03>\n* Outside\n<2027-01-04>\n")
    (org-mode)
    (let* ((start (calendar-absolute-from-gregorian '(12 28 2026)))
           (week (mediant--week (mediant--stored-dates (mediant--source-entries)) start)))
      (should (equal (mapcar (lambda (group) (mapcar #'mediant--stamp-title (cdr group))) week)
                     '(("Range" "Task" "Early" "Late") ("Range") nil nil nil nil ("Last"))))
      (should (equal (mediant--row-time (car (last (car week))) start) "15:00–16:00")))))

(ert-deftest mediant-directory-live-sources-and-navigation ()
  (skip-when (get-buffer "*Mediant*"))
  (let* ((dir (make-temp-file "mediant-week" t))
         (a (expand-file-name "a.org" dir))
         (b (expand-file-name "b.org" dir))
         (inbox (expand-file-name "inbox.org" dir))
         (nested (expand-file-name "nested" dir))
         (text "* Same\n<2026-12-28>\n<2026-12-28>\n")
         (today (calendar-absolute-from-gregorian '(12 28 2026)))
         (mediant-sources dir))
    (unwind-protect
        (save-window-excursion
          (cl-letf (((symbol-function 'mediant--today) (lambda () today)))
            (make-directory nested)
            (with-temp-file a (insert text))
            (with-temp-file b (insert text))
            (with-temp-file (expand-file-name "ignored.org" nested) (insert text))
            (make-symbolic-link a (expand-file-name "alias.org" dir))
            (should (equal (mediant--source-files dir) (list a b)))
            (should (= (length (mediant--stored-dates (mediant--read-sources a))) 2))
            (should-not (file-exists-p inbox))
            (should (= (length (mediant--stored-dates (mediant--read-sources (list b a b)))) 4))
            (mediant)
            (let ((view (current-buffer)))
              (should (= (how-many " Same$" (point-min) (point-max)) 4))
              (with-current-buffer (find-buffer-visiting a)
                (goto-char (point-max))
                (insert "* Unsaved\n<2027-01-04>\n"))
              (should-error (mediant-visit) :type 'user-error)
              (forward-line 3)
              (mediant-visit)
              (should (equal buffer-file-name b))
              (should (= (line-number-at-pos) 3))
              (pop-to-buffer view)
              (mediant-next-week)
              (should (looking-at ".*Unsaved"))
              (mediant-previous-week)
              (should-not (string-match-p "Unsaved" (buffer-string)))
              (call-interactively (key-binding (kbd "v")))
              (should (string-match-p "Unsaved" (buffer-string)))
              (with-temp-file inbox (insert "* New\n<2026-12-28>\n"))
              (mediant-today)
              (should (string-match-p " New$" (buffer-string)))
              (should (= (length (mediant--stored-dates (mediant--read-sources a))) 4))
              (should (= (length (mediant--stored-dates (mediant--read-sources inbox))) 1))
              (with-temp-buffer (insert-file-contents a) (should (equal text (buffer-string)))))))
      (when (get-buffer "*Mediant*") (kill-buffer "*Mediant*"))
      (dolist (file (list a b inbox))
        (let ((buffer (find-buffer-visiting file)))
          (when buffer
            (with-current-buffer buffer (set-buffer-modified-p nil))
            (kill-buffer buffer))))
      (delete-directory dir t))))

(defconst mediant-test--lists
  (let ((path (expand-file-name "../test/agenda-lists.json"
                                (file-name-directory (or load-file-name buffer-file-name))))
        (json-array-type 'list)
        (json-object-type 'alist))
    (json-read-file path)))

(ert-deftest mediant-shared-list-placement ()
  (with-temp-buffer
    (insert (alist-get 'source mediant-test--lists))
    (org-mode)
    (let* ((today (calendar-absolute-from-gregorian '(12 28 2026)))
           (agenda (mediant--project-agenda (mediant--source-entries) today
                                            (alist-get 'now mediant-test--lists)))
           (later (mediant--overview-later agenda)))
      (should (equal (caar later) (alist-get 'earliest mediant-test--lists)))
      (dolist (group `((overdue . ,(mediant--overview-overdue agenda))
                       (deadlines . ,(mediant--overview-deadlines agenda))
                       (tasks . ,(mediant--overview-tasks agenda))
                       (later . ,(mapcar #'cdr later))
                       (waiting . ,(mediant--overview-waiting agenda))
                       (someday . ,(mediant--overview-someday agenda))
                       (done . ,(mediant--overview-done agenda))
                       (cancelled . ,(mediant--overview-cancelled agenda))))
        (should (equal (mapcar #'mediant--location-title (cdr group))
                       (alist-get (car group) mediant-test--lists)))))))

(ert-deftest mediant-availability-and-project-boundaries ()
  (with-temp-buffer
    (insert "* Trip\n:PROPERTIES:\n:PROJECT: t\n:EARLIEST: 2027-01-02 07:00\n:END:\n"
            "** NEXT Pack\n** TODO Later\n:PROPERTIES:\n:EARLIEST: 2027-01-03\n:END:\n"
            "* DONE Old\n:PROPERTIES:\n:PROJECT: t\n:END:\n** TODO Hidden\n** WAITING Reply\n"
            "* TODO Outside\n")
    (org-mode)
    (let* ((entries (mediant--source-entries))
           (day (calendar-absolute-from-gregorian '(1 2 2027)))
           (before (mediant--project-agenda entries day "2027-01-02 06:59"))
           (after (mediant--project-agenda entries day "2027-01-02 07:00")))
      (should (equal (mapcar #'car (mediant--overview-later before))
                     '("2027-01-02 07:00" "2027-01-03")))
      (should (equal (mapcar #'mediant--entry-title (mediant--overview-tasks after))
                     '("Pack" "Outside")))
      (should (equal (mapcar #'mediant--entry-title (mediant--overview-waiting after))
                     '("Reply"))))))

(ert-deftest mediant-list-and-deadline-navigation ()
  (skip-when (get-buffer "*Mediant*"))
  (save-window-excursion
    (with-temp-buffer
      (let ((source (current-buffer))
            (mediant-sources nil))
        (insert "* WAITING Reply\nSCHEDULED: <2026-12-29> DEADLINE: <2026-12-29>\n"
                ":PROPERTIES:\n:WAITING_FOR: Ada\n:END:\n")
        (org-mode)
        (cl-letf (((symbol-function 'mediant--today)
                   (lambda () (calendar-absolute-from-gregorian '(12 28 2026)))))
          (unwind-protect
              (progn
                (mediant)
                (should (= 3 (how-many "Reply" (point-min) (point-max))))
                (mediant-next-week)
                (should (looking-at "  1d  ○ Reply"))
                (mediant-visit)
                (should (eq source (current-buffer)))
                (should (looking-back "DEADLINE: " (line-beginning-position)))
                (pop-to-buffer "*Mediant*")
                (search-forward "Venter · 1")
                (forward-line 1)
                (should (looking-at "  ▾ Ada · 1$"))
                (forward-line 1)
                (should (looking-at "    ○ Reply$"))
                (mediant-visit)
                (should (eq source (current-buffer)))
                (should (= (point) 1)))
            (when (get-buffer "*Mediant*") (kill-buffer "*Mediant*"))))))))

(ert-deftest mediant-reload-adds-navigation-to-existing-map ()
  (let ((mediant-mode-map (make-sparse-keymap)))
    (set-keymap-parent mediant-mode-map special-mode-map)
    (define-key mediant-mode-map (kbd "g") #'mediant-refresh)
    (define-key mediant-mode-map "n" #'mediant-next-week)
    (define-key mediant-mode-map "p" #'mediant-previous-week)
    (define-key mediant-mode-map "w" #'ignore)
    (with-temp-buffer
      (mediant-mode)
      (load "mediant" nil t)
      (should (eq (key-binding (kbd "n")) #'next-line))
      (should (eq (key-binding "p") #'previous-line))
      (should (eq (key-binding "N") #'mediant-next-week))
      (should (eq (key-binding "P") #'mediant-previous-week))
      (should (eq (key-binding "w") #'ignore))
      (should (eq (key-binding (kbd "t")) #'mediant-today))
      (should (eq (key-binding (kbd "v")) #'mediant-toggle-dates)))))

(defconst mediant-test--rule-path
  (expand-file-name "../test/rrule.json" (file-name-directory (or load-file-name buffer-file-name))))

(defun mediant-test--stamps (text)
  (with-temp-buffer
    (insert text)
    (org-mode)
    (mediant--stored-dates (mediant--source-entries))))

(ert-deftest mediant-recurrence-shared-rules ()
  (with-temp-buffer
    (insert-file-contents mediant-test--rule-path)
    (goto-char (point-min))
    (dolist (row (json-parse-buffer :array-type 'list :null-object nil))
      (pcase-let ((`(,raw ,start ,from ,to ,expected) row))
        (when start
          (let* ((text (format "* Event\n:PROPERTIES:\n:RRULE: %s\n:END:\n<%s>\n" raw start))
                 (stamp (car (mediant-test--stamps text))))
            (should (mediant--stamp-rule stamp))
            (should (equal expected
                           (mapcar (lambda (slot)
                                     (mediant-org-agenda--abs-to-iso (mediant--stamp-first slot)))
                                   (mediant--event-slots stamp (mediant-org-agenda--iso-to-abs from)
                                                         (mediant-org-agenda--iso-to-abs to)))))))))))

(ert-deftest mediant-recurrence-moves-into-week-and-cutoff ()
  (let* ((stamp (car (mediant-test--stamps
                      (concat "* Review\n:PROPERTIES:\n:RRULE: FREQ=MONTHLY;BYDAY=-1FR\n"
                              ":EXCEPTION-2027-01-29: reschedule 2027-04-01 13:00\n"
                              ":EXCEPTION-NOTE-2027-01-29: Bring keys\n"
                              ":EXCEPTION-2027-02-27: reschedule 2027-04-01\n"
                              ":EXCEPTION-2027-03-26: reschedule 2027-04-01\n"
                              ":SERIES-UNTIL: 2027-03-26\n:END:\n<2027-01-29 15:00-16:00>"))))
         (day (mediant-org-agenda--iso-to-abs "2027-04-01"))
         (slots (mediant--event-slots stamp day (+ day 6))))
    (should (= (length slots) 1))
    (should (equal (mediant--row-time (car slots) day) "13:00–14:00"))
    (should (equal (mediant--occurrence-title (car slots)) "Review · fra 2027-01-29 · Bring keys"))
    (should (mediant--remaining-event-p stamp day))
    (should-not (mediant--remaining-event-p stamp (1+ day)))))

(ert-deftest mediant-recurrence-scoped-and-inert ()
  (let* ((stamps (mediant-test--stamps
                  (concat "* Two\n:PROPERTIES:\n:M2-TEXT_2027-01-04_2330___+1W-EXCEPTION-2027-01-11: shift +45m\n"
                          ":END:\n<2027-01-04 23:30 +1w>\n<2027-01-04 23:30 +1w>\n"
                          "* Single\n:PROPERTIES:\n:EXCEPTION-2027-01-11: cancelled\n:END:\n<2027-01-11>")))
         (day (mediant-org-agenda--iso-to-abs "2027-01-11"))
         (week (mediant--week stamps day))
         (moved (cadr (cadr week))))
    (should (= 2 (length (cdar week))))
    (should (equal (mediant--row-time moved (1+ day)) "00:15"))
    (should (= (mediant--stamp-start moved) (mediant--stamp-start (cadr stamps))))
    (should (= (mediant--stamp-base moved) day))
    (should-not (mediant--stamp-skipped (cadar week)))))

(ert-deftest mediant-recurrence-only-outstanding-plan ()
  (dolist (spec '((" +1w" "") ("" ":RRULE: FREQ=WEEKLY;BYDAY=MO\n")))
    (let* ((stamp (car (mediant-test--stamps
                        (concat "* TODO Call\nDEADLINE: <2027-01-04" (car spec) ">\n"
                                ":PROPERTIES:\n" (cadr spec) ":EXCEPTION-2027-01-04: cancelled\n"
                                ":EXCEPTION-NOTE-2027-01-04: Away\n"
                                ":EXCEPTION-2027-01-11: shift +1d\n:END:\n"))))
           (slots (mediant--plan-slots stamp)))
      (should (= 2 (length slots)))
      (should (mediant--stamp-skipped (car slots)))
      (should (equal (mediant--stamp-note (car slots)) "Away"))
      (should (equal (mediant-org-agenda--abs-to-iso (mediant--stamp-first (cadr slots)))
                     "2027-01-12")))))

(ert-deftest mediant-recurrence-calendar-steps ()
  (dolist (case '(("<2027-01-31 +1m>" "2027-03-28")
                  ("<2024-02-29 +1y>" "2025-03-01")
                  ("<2026-12-01 +2d>" "2026-12-31")))
    (let ((day (mediant-org-agenda--iso-to-abs (cadr case)))
          (stamp (car (mediant-test--stamps (concat "* Test\n" (car case))))))
      (should (equal (mediant--base-days stamp day day) (list day))))))

(ert-deftest mediant-anniversary-uses-original-year-across-move ()
  (let* ((stamp (car (mediant-test--stamps
                      (concat "* Birthday\n:PROPERTIES:\n:SHOW-YEARS: t\n"
                              ":EXCEPTION-2026-12-31: shift +1d\n:END:\n<2000-12-31 +1y>"))))
         (day (mediant-org-agenda--iso-to-abs "2027-01-01"))
         (slot (car (mediant--event-slots stamp day day))))
    (should (string-match-p "Birthday (26 " (mediant--occurrence-title slot)))
    (should (equal (mediant--occurrence-title stamp) "Birthday"))))

(ert-deftest mediant-live-update-and-cleanup ()
  (skip-when (get-buffer "*Mediant*"))
  (save-window-excursion
    (with-temp-buffer
      (insert "* TODO Alpha\n")
      (org-mode)
      (let ((source (current-buffer)) view timer)
        (unwind-protect
            (progn
              (mediant source)
              (setq view (current-buffer) timer mediant--timer)
              (should (timerp timer))
              (with-current-buffer source (goto-char (point-min)) (insert "* TODO Beta\n"))
              (mediant--tick view)
              (should (looking-at ".*Alpha"))
              (should (string-match-p "Beta" (buffer-string)))
              (setq mediant--minute "previous minute")
              (cl-letf (((symbol-function 'mediant--source-entries)
                         (lambda () (ert-fail "Reparsed unchanged source"))))
                (mediant--tick view))
              (should-not (equal mediant--minute "previous minute")))
          (when (buffer-live-p view) (kill-buffer view)))
        (should-not (memq timer timer-list))))))

(defmacro mediant-test--with-view (text &rest body)
  "Run BODY in the agenda for TEXT on a fixed day."
  (declare (indent 1))
  `(progn
     (skip-when (get-buffer "*Mediant*"))
     (save-window-excursion
       (with-temp-buffer
         (insert ,text)
         (org-mode)
         (cl-letf (((symbol-function 'mediant--today)
                    (lambda () (calendar-absolute-from-gregorian '(12 28 2026))))
                   ((symbol-function 'mediant--current-minute)
                    (lambda () "2026-12-28 12:00")))
           (unwind-protect
               (progn (mediant (current-buffer)) ,@body)
             (when (get-buffer "*Mediant*") (kill-buffer "*Mediant*"))))))))

(ert-deftest mediant-reopen-preserves-view-and-resumes-updates ()
  (mediant-test--with-view "* TODO Alpha\n* TODO Beta\n"
    (mediant-toggle-range)
    (mediant-next-week)
    (mediant-search "Alpha")
    (search-forward "Alpha")
    (let ((view (current-buffer)) (source mediant--source) (pos (point))
          (mediant-sources nil))
      (quit-window)
      (should-not (buffer-local-value 'mediant--timer view))
      (cl-letf (((symbol-function 'read-file-name) (lambda (&rest _) (ert-fail "Unexpected prompt"))))
        (call-interactively #'mediant))
      (should (eq (current-buffer) view))
      (should (eq mediant--source source))
      (should (= (point) pos))
      (should (= mediant--days 30))
      (should (= mediant--offset 30))
      (should-not (string-match-p "Beta" (buffer-string)))
      (let ((timer mediant--timer))
        (should (timerp timer))
        (switch-to-buffer source)
        (insert "* TODO Alpha II\n")
        (call-interactively #'mediant)
        (should (eq timer mediant--timer))
        (should (string-match-p "Alpha II" (buffer-string))))
      (mediant source)
      (should (= mediant--days 7))
      (should (string-match-p "Beta" (buffer-string))))))

(ert-deftest mediant-range-navigation-and-placement ()
  (mediant-test--with-view
      (concat "* TODO First\nSCHEDULED: <2026-12-28> DEADLINE: <2026-12-30>\n"
              "* Last\n<2027-01-26>\n* Outside\n<2027-01-27>\n"
              "* Weekly\n<2026-12-28 +1w>\n")
    (should-not (string-match-p "Last" (buffer-string)))
    (call-interactively (key-binding (kbd "m")))
    (should (= 5 (how-many "Weekly" (point-min) (point-max))))
    (should (string-match-p "Last" (buffer-string)))
    (should-not (string-match-p "Outside" (buffer-string)))
    (mediant-next-week)
    (should (= mediant--offset 30))
    (should (string-match-p "Outside" (buffer-string)))
    (should (string-match-p "2d  ○ First" (buffer-string)))
    (mediant-previous-week)
    (mediant-toggle-deadlines)
    (should-not (text-property-any (point-min) (point-max) 'mediant-section 'deadlines))
    (should (= 2 (how-many "First" (point-min) (point-max))))
    (call-interactively (key-binding (kbd "h")))
    (should-not (string-match-p "h skjul tomme dager" (buffer-string)))
    (should (string-match-p "u frister på dato" (buffer-string)))
    (should-not (string-match-p "I morgen · 29. desember" (buffer-string)))
    (should (string-match-p "Onsdag · 30. desember" (buffer-string)))))

(ert-deftest mediant-filter-context-and-restored-folds ()
  (mediant-test--with-view
      (concat "#+FILETAGS: :home:\n* Trip :travel:\n:PROPERTIES:\n:PROJECT: t\n:END:\n"
              "** NEXT [#A] Pack :bags:\n** TODO [#B] Check\n* NEXT [#A] Outside\n")
    (call-interactively (key-binding (kbd "TAB")))
    (should (looking-at "▸ Når jeg har tid · 3"))
    (mediant-search "TRIP #home ags pack")
    (should (looking-at ".*Pack"))
    (should-not (string-match-p "Outside" (buffer-string)))
    (should-not (string-match-p "I dag · 28. desember" (buffer-string)))
    (mediant-search "")
    (should-not (string-match-p "Pack" (buffer-string)))
    (goto-char (point-min))
    (search-forward "Når jeg har tid")
    (mediant-toggle-section)
    (cl-letf (((symbol-function 'read-char-choice) (lambda (&rest _) ?t))
              ((symbol-function 'completing-read-multiple)
               (lambda (_prompt choices &rest _)
                 (should (member "travel" choices))
                 (should (member "home" choices))
                 '("home" "travel"))))
      (mediant-filter))
    (should (string-match-p "Når jeg har tid · 2" (buffer-string)))
    (cl-letf (((symbol-function 'read-char-choice) (lambda (&rest _) ?p))
              ((symbol-function 'completing-read) (lambda (&rest _) "A")))
      (mediant-filter))
    (mediant-toggle-tags)
    (should (looking-at ".*Pack.*\\[#A\\]"))
    (should-not (looking-at ".*#travel"))
    (should (string-match-p "Når jeg har tid · 1" (buffer-string)))
    (mediant-refresh)
    (should (looking-at ".*Pack"))
    (mediant-clear-filters)
    (should (string-match-p "Når jeg har tid · 3" (buffer-string)))))

(ert-deftest mediant-compact-rows-wrap-at-title ()
  (mediant-test--with-view
      (concat "* TODO Parcel\nDEADLINE: <2027-01-07>\n"
              "* TODO Reply\nDEADLINE: <2027-01-08 12:00>\n"
              "* La Bohème\n<2026-12-29 19:00>\n* Holiday\n<2026-12-29>\n")
    (dolist (row '(("  10d  ○ " "Parcel") ("  11d  12:00  ○ " "Reply")
                   ("  19:00  " "La Bohème") ("         " "Holiday")))
      (goto-char (point-min))
      (search-forward (concat (car row) (cadr row)))
      (should (equal (get-text-property (1- (point)) 'wrap-prefix)
                     (make-string (string-width (car row)) ?\s))))
    (mediant-toggle-deadlines)
    (mediant-next-week)
    (should (string-match-p "^  ○ Parcel · frist" (buffer-string)))))

(ert-deftest mediant-task-markers ()
  (mediant-test--with-view
      (concat "* NEXT Start\n* TODO Plan\n* WAITING Reply\n* SOMEDAY/MAYBE Travel\n"
              "* MAYBE Write\n* SOMEDAY Read\n* DONE Sent\n* CANCELLED Closed\n"
              "* Meeting\n<2026-12-29>\n")
    (should (string-match-p "Når jeg har tid · 2\n  ○ Start\n  ○ Plan$" (buffer-string)))
    (dolist (row '("○ Start" "○ Plan" "○ Reply" "○ Travel" "○ Write" "○ Read" "✓ Sent" "× Closed"))
      (goto-char (point-min))
      (search-forward row)
      (let ((pos (match-beginning 0)))
        (should (eq (get-text-property pos 'face)
                    (if (equal row "○ Start") 'mediant-next-marker 'mediant-secondary)))
        (should-not (get-text-property (+ pos 2) 'face))
        (should (equal (get-text-property pos 'wrap-prefix)
                       (make-string (+ 2 (- pos (line-beginning-position))) ?\s)))))
    (should (string-match-p "^  Meeting$" (buffer-string)))))

(ert-deftest mediant-norwegian-status-labels ()
  (should (equal (mapcar #'mediant--status-label
                         '("NEXT" "TODO" "WAITING" "SOMEDAY/MAYBE" "DONE" "CANCELLED"))
                 '("Neste" "Oppgave" "Venter" "Mulighet" "Ferdig" "Avlyst"))))

(ert-deftest mediant-language-switch-in-live-agenda ()
  (let ((mediant-language 'nb))
    (mediant-test--with-view
        (concat "* NEXT [#A] Pack\n:PROPERTIES:\n:EARLIEST: 2027-01-02\n:END:\n"
                "* TODO Other\n* Meeting\n<2027-01-01>\n")
      (goto-char (point-min))
      (search-forward "Pack")
      (dolist (row '((nb "Norsk bokmål" "I dag · 28. desember" "Fredag · 1. januar 2027"
                         "Senere" "neste · tidligst 2. jan." "Neste" "Vis dager")
                     (en "English" "Today · 28 December" "Friday · 1 January 2027"
                         "Later" "next · earliest 2 Jan" "Next" "Browse days")
                     (it "Italiano" "Oggi · 28 dicembre" "Venerdì · 1 gennaio 2027"
                         "Più avanti" "prossima · non prima del 2 gen" "Prossima" "Consulta giorni")
                     (de "Deutsch" "Heute · 28. Dezember" "Freitag · 1. Januar 2027"
                         "Später" "als Nächstes · frühestens 2. Jan." "Als Nächstes" "Tage und Aufgaben")))
        (pcase-let ((`(,language ,name ,today ,friday ,later ,detail ,next ,help) row))
          (cl-letf (((symbol-function 'completing-read) (lambda (&rest _) name)))
            (call-interactively (key-binding (kbd "L"))))
          (should (eq mediant-language language))
          (should (looking-back "Pack" (line-beginning-position)))
          (dolist (label (list today friday (concat later " · 1") (concat "Pack · " detail)))
            (should (string-match-p (regexp-quote label) (buffer-string))))
          (should (string-prefix-p help (documentation 'mediant-mode)))
          (cl-letf (((symbol-function 'completing-read) (lambda (&rest _) next)))
            (should (equal (mediant--read-status "") "NEXT")))))
      (cl-letf (((symbol-function 'read-char-choice) (lambda (&rest _) ?p))
                ((symbol-function 'completing-read) (lambda (&rest _) "Beliebige Priorität")))
        (mediant-filter))
      (mediant-set-language 'en)
      (should (string-match-p "Filters: Any priority" (buffer-string)))
      (should (string-match-p "Pack" (buffer-string)))
      (should-not (string-match-p "Other" (buffer-string)))
      (mediant-toggle-dates)
      (mediant-set-language 'it)
      (should (equal mode-name "Mediant · Date salvate"))
      (should (string-match-p "<2027-01-01>" (buffer-string))))))

(ert-deftest mediant-translation-coverage ()
  (dolist (row mediant--translations)
    (should (= 4 (length (cadr row))))
    (dolist (language '(nb en it de))
      (let ((mediant-language language))
        (should-not (string-empty-p (mediant--text (car row))))))))

(ert-deftest mediant-quiet-agenda-and-mixed-day ()
  (mediant-test--with-view
      (concat "* TODO Sum\nSCHEDULED: <2027-01-01>\n"
              "* Train\n<2027-01-01 14:13>\n"
              "* TODO Mail\nSCHEDULED: <2027-01-01 21:00>\n"
              "* TODO Parcel\nDEADLINE: <2027-01-06>\n"
              ":PROPERTIES:\n:EARLIEST: 2027-01-02 07:00\n:END:\n")
    (should (string-prefix-p "▾ Frister" (buffer-string)))
    (should (eq (key-binding (kbd "?")) #'describe-mode))
    (let ((name (buffer-name mediant--source)))
      (should-not (string-match-p (regexp-quote name) (buffer-string)))
      (should (string-prefix-p name (call-interactively (key-binding (kbd "w"))))))
    (should (= 2 (how-many "[Tt]idligst 2. jan. 07:00" (point-min) (point-max))))
    (search-forward "         ○ Sum · planlagt")
    (should (eq (get-text-property (1- (point)) 'face) 'mediant-secondary))
    (forward-line 1)
    (should (looking-at "  14:13  Train$"))
    (forward-line 1)
    (should (looking-at "  21:00  ○ Mail · planlagt$"))
    (should (equal (get-text-property (point) 'wrap-prefix) "           "))))

(ert-deftest mediant-aligned-countdowns-and-later-details ()
  (mediant-test--with-view
      (concat "* TODO Post\nDEADLINE: <2027-01-06>\n"
              ":PROPERTIES:\n:EARLIEST: 2027-01-01 21:00\n:END:\n"
              "* NEXT Pakke\nDEADLINE: <2027-01-15>\n"
              ":PROPERTIES:\n:EARLIEST: 2027-01-02\n:END:\n")
    (should (looking-at "   9d  ○ Post"))
    (should (equal (get-text-property (point) 'wrap-prefix) "         "))
    (forward-line 1)
    (should (looking-at "  18d  ○ Pakke"))
    (should (equal (get-text-property (point) 'wrap-prefix) "         "))
    (search-forward "Senere · 2")
    (forward-line 1)
    (should (looking-at "  ○ Post · tidligst 1. jan. 21:00$"))
    (should (equal (get-text-property (point) 'wrap-prefix) "    "))
    (forward-line 1)
    (should (looking-at "  ○ Pakke · neste · tidligst 2. jan.$"))
    (mediant-search "Post")
    (should (looking-at "  9d  ○ Post"))))

(ert-deftest mediant-later-shows-nearest-project ()
  (mediant-test--with-view
      (concat "* Reise\n:PROPERTIES:\n:PROJECT: t\n:EARLIEST: 2027-01-02\n:END:\n"
              "** Hyttetur\n:PROPERTIES:\n:PROJECT: t\n:END:\n"
              "*** NEXT Pakke\n** TODO Bestille billetter\n")
    (goto-char (point-min))
    (search-forward "Senere · 2")
    (forward-line 1)
    (should (looking-at "  ○ Pakke · neste · Hyttetur · tidligst 2. jan.$"))
    (forward-line 1)
    (should (looking-at "  ○ Bestille billetter · Reise · tidligst 2. jan.$"))))

(ert-deftest mediant-norwegian-week-across-new-year ()
  (mediant-test--with-view
      (concat "* TODO Pakke\nDEADLINE: <2027-01-06>\n"
              ":PROPERTIES:\n:EARLIEST: 2027-01-02 07:00\n:END:\n"
              "* La Bohème\n<2026-12-29 18:00>\n* Tur\n<2027-01-02>\n* Tur\n<2027-01-03>\n")
    (should (looking-at "  9d  ○ Pakke · Tidligst 2. jan. 07:00$"))
    (should (eq (get-text-property (+ (point) 2) 'face) 'mediant-secondary))
    (forward-line 1)
    (should (looking-at "\n  I dag · 28. desember\n\n▾ I morgen · 29. desember\n  18:00  La Bohème"))
    (should (search-forward "Fredag · 1. januar 2027"))
    (should (= 1 (how-many "2027" (point-min) (point-max))))
    (mediant-toggle-empty-days)
    (should (string-match-p "Lørdag · 2. januar 2027" (buffer-string)))
    (should (string-match-p "Søndag · 3. januar$" (buffer-string)))
    (should (= 1 (how-many "2027" (point-min) (point-max))))))

(ert-deftest mediant-today-heading ()
  (dolist (source '("" "* Møte\n<2026-12-28>\n"))
    (mediant-test--with-view source
      (goto-char (point-min))
      (search-forward "I dag")
      (should (eq (get-text-property (1- (point)) 'face) 'mediant-today-heading))
      (should (eq (face-attribute 'mediant-today-heading :background) 'unspecified))
      (search-forward "I morgen")
      (should (eq (get-text-property (1- (point)) 'face) 'bold)))))

(ert-deftest mediant-today-spacing ()
  (mediant-test--with-view ""
    (should (string-prefix-p
             "\n  I dag · 28. desember\n\n  I morgen · 29. desember\n  Onsdag · 30. desember"
             (buffer-string))))
  (mediant-test--with-view "* Møte\n<2026-12-28>\n"
    (should (string-prefix-p
             "\n▾ I dag · 28. desember\n  Møte\n\n  I morgen · 29. desember"
             (buffer-string)))
    (mediant-toggle-section)
    (should (string-prefix-p
             "\n▸ I dag · 28. desember\n\n  I morgen · 29. desember"
             (buffer-string)))))

(ert-deftest mediant-empty-day-has-no-fold ()
  (mediant-test--with-view "* TODO Parcel\nDEADLINE: <2027-01-07>\n"
    (goto-char (point-min))
    (search-forward "I dag · 28. desember")
    (beginning-of-line)
    (should (looking-at "  I dag · 28. desember$"))
    (should-error (mediant-toggle-section) :type 'user-error)
    (should-not mediant--folded)))

(ert-deftest mediant-day-fold-and-time-grid ()
  (mediant-test--with-view "* Meeting\n<2026-12-28 10:00>\n* Other\n<2026-12-29>\n"
    (mediant-toggle-grid)
    (should (string-match-p "08:00" (buffer-string)))
    (should-not (string-match-p "^  10:00$" (buffer-string)))
    (mediant-toggle-section)
    (should-not (string-match-p "Meeting" (buffer-string)))
    (should (string-match-p "Other" (buffer-string)))
    (mediant-next-week)
    (mediant-previous-week)
    (should-not (string-match-p "Meeting" (buffer-string)))
    (mediant-search "Meeting")
    (should (looking-at ".*Meeting"))
    (mediant-clear-filters)
    (should-not (string-match-p "Meeting" (buffer-string)))))

(ert-deftest mediant-closed-and-skipped-visibility ()
  (mediant-test--with-view
      (concat "* DONE Finished\n* DONE Keeps event\n<2026-12-28>\n"
              "* CANCELLED Removed\n* MAYBE Later\n* SOMEDAY Idea\n"
              "* Class\n:PROPERTIES:\n:EXCEPTION-2026-12-28: cancelled\n:END:\n<2026-12-28 +1w>\n")
    (should (string-match-p (regexp-quote "[Hoppet over]") (buffer-string)))
    (mediant-toggle-completed)
    (should-not (string-match-p "Finished\\|Removed\\|\\[Hoppet over\\]" (buffer-string)))
    (should (string-match-p "Keeps event" (buffer-string)))
    (cl-letf (((symbol-function 'read-char-choice) (lambda (&rest _) ?s))
              ((symbol-function 'completing-read) (lambda (&rest _) "Ferdig")))
      (mediant-filter))
    (should (string-match-p "Finished" (buffer-string)))
    (setq mediant--status "SOMEDAY/MAYBE")
    (mediant--redraw)
    (should (string-match-p "Muligheter · 2" (buffer-string)))))

(ert-deftest mediant-read-description-and-checklist-boundaries ()
  (with-temp-buffer
    (insert "* First\n<2026-12-28>\nPickup <2026-12-29>\n\n- Receipt\n  - [ ] Order\n"
            "    Nested continuation\n- [X] Paid\n** Child\n- [-] Partial\n"
            "* Other\n- State \"DONE\" from \"TODO\"\n  log continuation\n- Plain\n"
            "* Literal\nIgnore me\n#+begin_src description\n  ,,hello\n  ,#+end_src\n#+end_src")
    (org-mode)
    (let* ((entries (mediant--source-entries))
           (boxes (mediant--entry-boxes (car entries))))
      (should (equal (mapcar #'mediant--entry-body entries)
                     '("Pickup <2026-12-29>\n\n- Receipt" nil "- Plain" ",hello\n#+end_src")))
      (should (equal (mapcar #'mediant--box-title boxes) '("Order" "Paid")))
      (should (equal (mapcar #'mediant--box-depth boxes) '(1 0)))
      (should (eq (mediant--box-state (car (mediant--entry-boxes (cadr entries)))) 'trans)))))

(ert-deftest mediant-waiting-groups ()
  (mediant-test--with-view
      (concat "* WAITING Unknown\n"
              "* WAITING First\n:PROPERTIES:\n:WAITING_FOR: Ada\n:END:\n"
              "* WAITING Second\n:PROPERTIES:\n:WAITING_FOR: ADA\n:END:\n")
    (should (string-match-p "Venter · 3\n  ▾ Ada · 2\n    ○ First\n    ○ Second\n  ▾ Ikke angitt · 1\n    ○ Unknown"
                            (buffer-string)))
    (call-interactively (key-binding (kbd "W")))
    (should (looking-at "▾ Venter · 3\n  ○ Unknown\n  ○ First · Ada\n  ○ Second · ADA"))
    (should mediant--group-someday)))

(ert-deftest mediant-group-spacing ()
  (mediant-test--with-view
      (concat "* WAITING Reply\n* MAYBE Idea :art:\nFirst line\nSecond line\n"
              "- [ ] Check\n* MAYBE Another :art:\n* MAYBE Other\n")
    (search-forward "Idea")
    (mediant-toggle-description)
    (cl-letf (((symbol-function 'frame-char-height) (lambda (&optional _) 20)))
      (mediant-toggle-checklist))
    (goto-char (point-min))
    (search-forward "Reply")
    (should (equal (get-text-property (line-end-position) 'line-spacing) 1.0))
    (forward-line 1)
    (should (looking-at "▾ Muligheter · 3"))
    (should (equal (get-text-property (line-end-position) 'line-spacing) 0.5))
    (forward-line 1)
    (should (looking-at "  ▾ #art · 2"))
    (should (eq (get-text-property (point) 'face) 'bold))
    (should (eq (get-text-property (1- (line-end-position)) 'face) 'mediant-secondary))
    (should (equal (get-text-property (line-end-position) 'line-spacing) 2))
    (forward-line 1)
    (should (equal (get-text-property (point) 'wrap-prefix) "      "))
    (dolist (text '("    ○ Idea" "        First line" "        Second line"))
      (should (looking-at-p text))
      (should-not (get-text-property (line-end-position) 'line-spacing))
      (forward-line 1))
    (should (looking-at-p (regexp-quote "        [ ] Check")))
    (should (equal (get-text-property (line-end-position) 'line-spacing) 2))
    (forward-line 1)
    (should (looking-at "    ○ Another"))
    (should (equal (get-text-property (line-end-position) 'line-spacing) 0.5))))

(ert-deftest mediant-someday-groups ()
  (mediant-test--with-view
      "* MAYBE Other\n* Parent :work:\n** SOMEDAY Idea :art:work:\nBody\n** MAYBE Trip\n"
    (should (string-match-p "Muligheter · 3\n  ▾ #art · 1\n    ○ Idea  #work.*\n  ▾ #work · 2\n    ○ Idea  #art.*\n    ○ Trip\n  ▾ Uten etiketter · 1\n    ○ Other"
                            (buffer-string)))
    (mediant-toggle-description)
    (should (= 1 (how-many "Body" (point-min) (point-max))))
    (mediant-toggle-section)
    (should (looking-at "  ▸ #art · 1"))
    (should (= 1 (how-many "^ +○ Idea" (point-min) (point-max))))
    (mediant-search "Idea")
    (should (= 2 (how-many "^ +○ Idea" (point-min) (point-max))))
    (should (string-match-p "Muligheter · 1" (buffer-string)))
    (mediant-clear-filters)
    (should (string-match-p "▸ #art" (buffer-string)))
    (call-interactively (key-binding (kbd "M")))
    (should (= 1 (how-many "^ +○ Idea" (point-min) (point-max))))
    (mediant-toggle-someday-groups)
    (search-forward "Idea")
    (mediant-visit)
    (should (= (line-number-at-pos) 3))))

(ert-deftest mediant-detail-folds-and-checkbox-source ()
  (mediant-test--with-view
      "* WAITING Reply\nSCHEDULED: <2026-12-28>\nAbout the parcel\n- [X] Paid\n- [ ] Check\n"
    (should (looking-at ".*▸  ▸ 1/2$"))
    (call-interactively (key-binding (kbd "b")))
    (call-interactively (key-binding (kbd "c")))
    (should (looking-at ".*▾  ▾ 1/2$"))
    (should (= 1 (how-many "About the parcel" (point-min) (point-max))))
    (should (= 1 (how-many "Paid" (point-min) (point-max))))
    (mediant-toggle-completed)
    (should-not (string-match-p "Paid" (buffer-string)))
    (should (looking-at ".*1/2"))
    (search-forward "[ ] Check")
    (mediant-visit)
    (should (looking-at-p (regexp-quote "[ ] Check")))
    (should (= (line-number-at-pos) 5))))

(ert-deftest mediant-today-availability-and-deadline-conflicts ()
  (mediant-test--with-view
      (concat "* Holiday\n:PROPERTIES:\n:PROJECT: t\n:EARLIEST: 2026-12-28 07:00\n:END:\n"
              "** TODO Pack\nDEADLINE: <2027-01-01>\n"
              "** NEXT Early\nDEADLINE: <2026-12-28 06:59>\n"
              "** TODO Today\nDEADLINE: <2026-12-28>\n"
              "* TODO Date only\n:PROPERTIES:\n:EARLIEST: 2026-12-28\n:END:\n")
    (setq mediant--hide-empty t)
    (let ((entries (mediant--read-sources mediant--source))
          (today (mediant--today))
          (inhibit-read-only t))
      (dolist (clock '("06:59" "07:00"))
        (erase-buffer)
        (mediant--insert-agenda
         (mediant--project-agenda entries today (concat "2026-12-28 " clock)) today)
        (goto-char (point-min))
        (let ((before (equal clock "06:59")))
          (search-forward "I dag")
          (should (eq (get-text-property (1- (point)) 'face)
                      (if before 'mediant-secondary 'mediant-deadline-critical)))
          (forward-line 1)
          (should (eq (get-text-property (+ 2 (point)) 'face) 'mediant-deadline-critical))
          (should (eq before (and (looking-at-p ".*(etter fristen)") t)))
          (search-forward "Early")
          (should-not (get-text-property (1- (point)) 'face))
          (search-forward "4d")
          (should (eq (get-text-property (1- (point)) 'face)
                      (if before 'mediant-secondary 'mediant-deadline-warning)))
          (should (eq before (and (looking-at-p ".*Pack · Holiday · Tidligst 28. des. 07:00") t)))
          (search-forward "Pack")
          (should (eq (get-text-property (1- (point)) 'face)
                      (and before 'mediant-secondary)))
          (search-forward "  Tidligst\n")
          (should (looking-at-p ".*Date only"))
          (should (search-forward "07:00" nil t))
          (should (eq before (and (search-forward "Senere · 3" nil t) t))))))))

(ert-deftest mediant-earliest-uses-markers-without-status-labels ()
  (mediant-test--with-view
      (concat "* TODO Hent posten\n:PROPERTIES:\n:EARLIEST: 2026-12-28 21:00\n:END:\n"
              "* NEXT Ring\n:PROPERTIES:\n:EARLIEST: 2026-12-28 22:00\n:END:\n")
    (goto-char (point-min))
    (search-forward "  Tidligst\n")
    (should (looking-at "  21:00  ○ Hent posten$"))
    (forward-line 1)
    (should (looking-at "  22:00  ○ Ring$"))
    (search-forward "○")
    (should (eq (get-text-property (1- (point)) 'face) 'mediant-next-marker))))

(ert-deftest mediant-automatic-next-filter-and-source-history ()
  (mediant-test--with-view
      "* Show\n:PROPERTIES:\n:PROJECT: t\n:PROJECT-MODE: sequential\n:END:\n** TODO Draw\n** TODO Print\n"
    (setq mediant--status "NEXT")
    (mediant--redraw)
    (should (looking-at "  ○ Draw"))
    (should-not (string-match-p "Print" (buffer-string)))
    (mediant-toggle-done)
    (should (string-match-p "○ Print" (buffer-string)))
    (with-current-buffer mediant--source
      (should (string-match-p (regexp-quote "** DONE Draw\n:LOGBOOK:\n- State \"DONE\"       from \"TODO\"")
                              (buffer-string)))
      (should (string-suffix-p "** TODO Print\n" (buffer-string))))))

(ert-deftest mediant-edit-checkbox-identity-and-undo ()
  (let ((text "* TODO Parent\n- [ ] Same\n  - [-] Same\n- [x] Done\n** TODO Child\n- [ ] Same\n"))
    (mediant-test--with-view text
      (let ((source mediant--source))
        (with-current-buffer source (buffer-enable-undo))
        (mediant-toggle-checklist)
        (search-forward "[-] Same")
        (should (eq (key-binding "D") 'mediant-toggle-completed))
        (should-not (eq (key-binding (kbd "SPC")) 'mediant-toggle-done))
        (call-interactively (key-binding (kbd "d")))
        (should (string-match-p "2/3" (buffer-string)))
        (with-current-buffer source
          (should (equal (buffer-string) (string-replace "[-]" "[X]" text)))
          (undo-only 1)
          (should (equal (buffer-string) text)))
        (should-error (mediant-toggle-done) :type 'user-error)))))

(ert-deftest mediant-completion-keeps-agenda-position ()
  (mediant-test--with-view "* TODO Alpha\n* TODO Bravo\n* TODO Charlie\n* DONE Delta\n"
    ;; Keep the unsaved-changes banner present across both renders.
    (setq mediant--edited-sources (list mediant--source))
    (mediant-refresh)
    (search-forward "Bravo")
    (let ((line (line-number-at-pos))
          (column (current-column)))
      (mediant-toggle-done)
      (should (= line (line-number-at-pos)))
      (should (= column (current-column)))
      (should (looking-back "Charl" (line-beginning-position)))
      (should (string-match-p "DONE Bravo" (with-current-buffer mediant--source (buffer-string)))))))

(ert-deftest mediant-completion-keeps-scrolled-next-position ()
  (mediant-test--with-view
      (mapconcat (lambda (n) (format "* NEXT Task %02d" n)) (number-sequence 1 60) "\n")
    (setq mediant--edited-sources (list mediant--source))
    (mediant-refresh)
    (search-forward "Task 25")
    (set-window-start nil (line-beginning-position))
    (search-forward "Task 32")
    (let ((line (line-number-at-pos))
          (top (line-number-at-pos (window-start))))
      (dolist (next '("Task 33" "Task 34"))
        (mediant-toggle-done)
        (should (looking-back next (line-beginning-position)))
        (should (= line (line-number-at-pos)))
        (should (= top (line-number-at-pos (window-start))))))))

(ert-deftest mediant-edit-status-and-reopen ()
  (mediant-test--with-view
      "* WAITING Mail :home:\nSCHEDULED: <2026-12-28 Mon +1w>\n:PROPERTIES:\n:WAITING_FOR: Ada\n:END:\n- [X] Check\n"
    (cl-letf (((symbol-function 'completing-read) (lambda (&rest _) "Ferdig")))
      (call-interactively (key-binding (kbd "s"))))
    (with-current-buffer mediant--source
      (should (string-prefix-p (concat "* DONE Mail :home:\nSCHEDULED: <2026-12-28 Mon +1w>\n"
                                       ":PROPERTIES:\n:WAITING_FOR: Ada\n:END:\n:LOGBOOK:\n- State \"DONE\"")
                               (buffer-string)))
      (should (string-suffix-p "- [X] Check\n" (buffer-string)))))
  (mediant-test--with-view "* CANCELLED Stop\n"
    (mediant-toggle-done)
    (should (equal (with-current-buffer mediant--source (buffer-string)) "* TODO Stop\n"))
    (goto-char (point-min))
    (search-forward "Stop")
    (mediant-toggle-done)
    (should (string-prefix-p "* DONE Stop\n:LOGBOOK:\n- State " (with-current-buffer mediant--source (buffer-string))))))

(defun mediant-test--normalize-log-time ()
  "Replace the completion time in a NEXT task log for exact source comparisons."
  (replace-regexp-in-string
   (rx bol "- State \"DONE\"       from \"NEXT\"       ["
       (= 4 digit) "-" (= 2 digit) "-" (= 2 digit) " " (+ (not (any "\n")))
       " " (= 2 digit) ":" (= 2 digit) "]" eol)
   "<completion>" (buffer-string)))

(ert-deftest mediant-edit-logbook-placement ()
  (dolist (setting '(nil t "HISTORY"))
    (let* ((org-log-into-drawer setting)
           (drawer (if (stringp setting) setting "LOGBOOK"))
           (body (concat "Notes\n:" drawer ":\nCLOCK: [2026-12-20 Sun 10:00]\n:END:\n"
                         "- State \"TODO\" from \"WAITING\" [2026-12-19 Sat 10:00]\n")))
      (mediant-test--with-view (concat "* NEXT Review\n" body)
        (mediant-toggle-done)
        (with-current-buffer mediant--source
          (should (equal (mediant-test--normalize-log-time)
                         (concat "* DONE Review\n" (string-replace "CLOCK:" "<completion>\nCLOCK:" body))))
          (should (equal setting org-log-into-drawer)))))))

(ert-deftest mediant-edit-repeating-plans-once ()
  (let ((original mediant-org-agenda-mode)
        (text (concat "* NEXT Review [1/1]\nSCHEDULED: <2026-12-28 Mon +1w> DEADLINE: <2026-12-31 Thu +1m>\n"
                      "<2026-12-28 Mon 09:00 +1w>\n- [X] Send\n** TODO Child\n- [X] Keep\n")))
    (unwind-protect
        (dolist (enabled '(1 -1))
          (mediant-org-agenda-mode enabled)
          (mediant-test--with-view text
            (with-current-buffer mediant--source (buffer-enable-undo))
            (goto-char (point-min))
            (search-forward "09:00")
            (mediant-toggle-done)
            (with-current-buffer mediant--source
              (should (equal (mediant-test--normalize-log-time)
                             (concat "* NEXT Review [0/1]\nSCHEDULED: <2027-01-04 Mon +1w> DEADLINE: <2027-01-31 Sun +1m>\n"
                                     ":LOGBOOK:\n<completion>\n:END:\n"
                                     "<2026-12-28 Mon 09:00 +1w>\n- [ ] Send\n** TODO Child\n- [X] Keep\n")))
              (undo-only 1)
              (should (equal text (buffer-string))))))
      (mediant-org-agenda-mode (if original 1 -1)))))

(ert-deftest mediant-edit-rule-skips-moves-and-cutoff ()
  (mediant-test--with-view
      (concat "* TODO Call\nDEADLINE: <2026-12-28 Mon>\n:PROPERTIES:\n:RRULE: FREQ=WEEKLY;BYDAY=MO\n"
              ":EXCEPTION-2026-12-28: cancelled\n:EXCEPTION-2027-01-04: reschedule 2027-01-13\n"
              ":EXCEPTION-2027-01-11: cancelled\n:SERIES-UNTIL: 2027-01-25\n:END:\n")
    (mediant-toggle-done)
    (should (string-prefix-p "* TODO Call\nDEADLINE: <2027-01-18 Mon>" (with-current-buffer mediant--source (buffer-string))))
    (goto-char (point-min))
    (search-forward "Call")
    (mediant-toggle-done)
    (with-current-buffer mediant--source
      (should (string-prefix-p "* DONE Call" (buffer-string)))
      (goto-char (point-min))
      (search-forward ":END:\n")
      (should (= 2 (how-many "^- State \"DONE\" +from \"TODO\"" (point) (point-max)))))))

(ert-deftest mediant-edit-refuses-invalid-targets ()
  (mediant-test--with-view "* Event\n<2026-12-28>\n"
    (should-error (mediant-toggle-done) :type 'user-error))
  (mediant-test--with-view "* TODO Read\n"
    (let ((source mediant--source))
      (with-current-buffer source (setq buffer-read-only t))
      (should-error (mediant-toggle-done) :type 'buffer-read-only)
      (with-current-buffer source (setq buffer-read-only nil))
      (cl-letf (((symbol-function 'completing-read)
                 (lambda (&rest _) (with-current-buffer source (insert "Changed")) "Neste")))
        (should-error (mediant-set-status) :type 'user-error))
      (should (equal (with-current-buffer source (buffer-string)) "* TODO Read\nChanged")))))

(ert-deftest mediant-edit-file-conflict ()
  (let ((file (make-temp-file "mediant-edit" nil ".org" "* TODO Read\n")))
    (unwind-protect
        (mediant-test--with-view "* TODO Read\n"
          (with-current-buffer mediant--source
            (setq buffer-file-name file)
            (set-visited-file-modtime))
          (with-temp-file file (insert "* NEXT A different task\n"))
          (should-error (mediant-toggle-done) :type 'user-error)
          (should (equal (with-current-buffer mediant--source (buffer-string)) "* TODO Read\n")))
      (delete-file file))))

(ert-deftest mediant-edit-save-only-on-request ()
  (let* ((mediant-auto-save nil)
         (dir (make-temp-file "mediant-save" t))
         (file (expand-file-name "work.org" dir))
         (text "* TODO Test\n")
         (make-backup-files nil))
    (unwind-protect
        (progn
          (with-temp-file file (insert text))
          (mediant-test--with-view text
            (with-current-buffer mediant--source
              (setq buffer-file-name file)
              (set-visited-file-modtime)
              (set-buffer-modified-p nil))
            (mediant-toggle-done)
            (should (string-match-p "Ulagret:" (buffer-string)))
            (cl-letf (((symbol-function 'y-or-n-p) (lambda (&rest _) nil)))
              (mediant-save-sources))
            (with-temp-buffer (insert-file-contents file) (should (equal text (buffer-string))))
            (cl-letf (((symbol-function 'y-or-n-p) (lambda (&rest _) t)))
              (call-interactively (key-binding (kbd "C-c C-s"))))
            (should-not (mediant--pending-sources))
            (with-temp-buffer
              (insert-file-contents file)
              (should (string-prefix-p "* DONE Test\n:LOGBOOK:\n- State" (buffer-string))))))
      (delete-directory dir t))))

(ert-deftest mediant-edit-scoped-plan-and-atomic-conflict ()
  (dolist (conflict '(nil t))
    (let ((text (concat "* NEXT Review\nDEADLINE: <2026-12-28 Mon +1w>\n:PROPERTIES:\n"
                        ":M1-DEADLINE_2026-12-28____+1W-EXCEPTION-2027-01-04: cancelled\n"
                        (when conflict ":M1-DEADLINE_2027-01-11____+1W-EXCEPTION-2027-01-04: shift +1d\n")
                        ":END:\n")))
      (mediant-test--with-view text
        (if conflict
            (progn
              (should-error (mediant-toggle-done) :type 'user-error)
              (should (equal text (with-current-buffer mediant--source (buffer-string)))))
          (mediant-toggle-done)
          (should (equal (concat (string-replace "2026-12-28" "2027-01-11" text) ":LOGBOOK:\n<completion>\n:END:\n")
                         (with-current-buffer mediant--source (mediant-test--normalize-log-time)))))))))

(ert-deftest mediant-edit-catch-up-and-restart ()
  (let* ((day (mediant-org-agenda--iso-to-abs "2026-12-28"))
         (stamps (mediant-test--stamps
                  "* NEXT A\nSCHEDULED: <2026-12-14 09:00 ++1w> DEADLINE: <2026-12-15 .+1w>\n")))
    (should (= day (mediant--successor (car stamps) day 539)))
    (should (= (+ 7 day) (mediant--successor (car stamps) day 540)))
    (should (= (+ 7 day) (mediant--successor (cadr stamps) day 540)))))

(provide 'mediant-test)
;;; mediant-test.el ends here
