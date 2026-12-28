;;; mediant-test.el --- Source navigation tests -*- lexical-binding: t; -*-

(require 'ert)
(require 'json)
(require 'mediant)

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
        (let ((stamps (mediant--source-stamps))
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
    (should (equal (mapcar #'mediant--stamp-raw (mediant--source-stamps))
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
           (week (mediant--week (mediant--source-stamps) start)))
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
            (should (= (length (mediant--read-sources a)) 2))
            (should-not (file-exists-p inbox))
            (should (= (length (mediant--read-sources (list b a b))) 4))
            (mediant)
            (let ((view (current-buffer)))
              (should (= (how-many " Same " (point-min) (point-max)) 4))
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
              (mediant-toggle-dates)
              (should (string-match-p "Unsaved" (buffer-string)))
              (with-temp-file inbox (insert "* New\n<2026-12-28>\n"))
              (mediant-today)
              (should (string-match-p " New " (buffer-string)))
              (should (= (length (mediant--read-sources a)) 4))
              (should (= (length (mediant--read-sources inbox)) 1))
              (with-temp-buffer (insert-file-contents a) (should (equal text (buffer-string)))))))
      (when (get-buffer "*Mediant*") (kill-buffer "*Mediant*"))
      (dolist (file (list a b inbox))
        (let ((buffer (find-buffer-visiting file)))
          (when buffer
            (with-current-buffer buffer (set-buffer-modified-p nil))
            (kill-buffer buffer))))
      (delete-directory dir t))))

(provide 'mediant-test)
;;; mediant-test.el ends here
