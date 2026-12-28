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
          (when (get-buffer "*Mediant*") (kill-buffer "*Mediant*")))))))

(ert-deftest mediant-protect-unrelated-buffer ()
  (with-temp-buffer
    (rename-buffer "*Mediant*")
    (insert "Keep this text")
    (with-temp-buffer
      (org-mode)
      (should-error (mediant) :type 'user-error))
    (should (equal (buffer-string) "Keep this text"))))

(provide 'mediant-test)
;;; mediant-test.el ends here
