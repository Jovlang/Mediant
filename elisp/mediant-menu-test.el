;;; mediant-menu-test.el --- Tests for the shared Org menu -*- lexical-binding: t; -*-

;;; Code:

(require 'ert)
(require 'mediant)
(require 'mediant-menu)
(defvar org-time-was-given)

(defmacro mediant-menu-test--with-files (&rest body)
  "Run BODY with a temporary project file and a real capture session."
  (declare (indent 0))
  `(progn
     (skip-when (or (get-buffer "*Mediant*") (bound-and-true-p org-capture-mode)))
     ;; Keyboard macros run post-command hooks, including deferred Org logs
     ;; left by earlier batch tests whose temporary buffers have been killed.
     (cl-letf (((default-value 'post-command-hook)
                (remq #'org-add-log-note (default-value 'post-command-hook))))
       (save-window-excursion
         (let* ((dir (make-temp-file "mediant-menu-" t))
                (org-directory dir)
                (work (expand-file-name "work.org" dir))
                (inbox (expand-file-name "inbox.org" dir))
                (mediant-sources dir)
                (org-bookmark-names-plist nil)
                (make-backup-files nil)
                (org-capture-templates `(("z" "Personal" entry (file ,inbox) "* %?"))))
           (unwind-protect
               (progn
                 (with-temp-file work
                   (insert "* Ferie\n:PROPERTIES:\n:PROJECT: t\n:END:\n** Notat\n"))
                 (switch-to-buffer (find-file-noselect work))
                 ,@body)
             (when (bound-and-true-p org-capture-mode) (org-capture-kill))
             (when (get-buffer "*Mediant*") (kill-buffer "*Mediant*"))
             (dolist (file (list work inbox))
               (when-let* ((buffer (find-buffer-visiting file)))
                 (with-current-buffer buffer (set-buffer-modified-p nil))
                 (kill-buffer buffer)))
             (delete-directory dir t)))))))

(ert-deftest mediant-menu-from-agenda ()
  (mediant-menu-test--with-files
    (goto-char (point-max))
    (insert "* TODO Første\n* TODO Andre\n")
    (let ((source (current-buffer)))
      (mediant source)
      (should (eq (key-binding (kbd "C-c m")) #'mediant-menu))
      (search-forward "Andre")
      (cl-letf (((symbol-function 'completing-read) (lambda (&rest _) "Neste")))
        (execute-kbd-macro (kbd "C-c m s RET")))
      (should (eq (current-buffer) source))
      (should (string-suffix-p "* TODO Første\n* NEXT Andre\n" (buffer-string)))
      (mediant)
      (with-current-buffer source (insert "Endret"))
      (should-error (call-interactively (key-binding (kbd "C-c m"))) :type 'user-error)
      (should (derived-mode-p 'mediant-mode)))))

(ert-deftest mediant-menu-capture-first ()
  (mediant-menu-test--with-files
    (mediant)
    (execute-kbd-macro (kbd "a"))
    (should org-capture-mode)
    (should (equal (buffer-string) "* \n"))
    (insert "Ny plan")
    (cl-letf (((symbol-function 'completing-read) (lambda (&rest _) "Sekvensielt prosjekt"))
              ((symbol-function 'org-read-date)
               (lambda (&rest _) (setq org-time-was-given t) (encode-time 0 0 7 2 1 2027))))
      (execute-kbd-macro (kbd "C-c m P e RET")))
    (should org-capture-mode)
    (should (equal (org-entry-get nil "EARLIEST") "2027-01-02 07:00"))
    (should (equal (org-entry-get nil "PROJECT-MODE") "sequential"))
    (should-not (mediant--entry-state (mediant-menu--entry)))
    (execute-kbd-macro (kbd "C-c C-c"))
    (should (derived-mode-p 'mediant-mode))
    (should (assq (find-buffer-visiting inbox) mediant--snapshots))
    (should (equal (caar org-capture-templates) "z"))
    (with-temp-buffer
      (insert-file-contents inbox)
      (should (string-prefix-p "* Ny plan\n:PROPERTIES:" (buffer-string)))
      (should (re-search-forward "^:PROJECT: +t$" nil t)))))

(ert-deftest mediant-menu-personal-capture-abort ()
  (mediant-menu-test--with-files
    (with-temp-file inbox (insert "* Original\n"))
    (org-capture nil "z")
    (insert "Svar")
    (cl-letf (((symbol-function 'read-string) (lambda (&rest _) "Ada")))
      (execute-kbd-macro (kbd "C-c m w RET")))
    (should (equal (org-entry-get nil "WAITING_FOR") "Ada"))
    (should (equal (mediant--entry-state (mediant-menu--entry)) "WAITING"))
    (org-capture-kill)
    (with-temp-buffer
      (insert-file-contents inbox)
      (should (equal (buffer-string) "* Original\n")))))

(ert-deftest mediant-menu-refile-capture ()
  (mediant-menu-test--with-files
    (mediant)
    (execute-kbd-macro (kbd "a"))
    (insert "Hent posten\nBeskrivelse")
    (cl-letf (((symbol-function 'completing-read)
               (lambda (_prompt choices &rest _) (caar choices))))
      (execute-kbd-macro (kbd "C-c m s l")))
    (should (derived-mode-p 'mediant-mode))
    (should (= (length (mediant--pending-sources)) 2))
    (cl-letf (((symbol-function 'y-or-n-p) (lambda (&rest _) t)))
      (mediant-save-sources))
    (with-temp-buffer
      (insert-file-contents work)
      (should (string-match-p "\\*\\* NEXT Hent posten\nBeskrivelse" (buffer-string))))
    (with-temp-buffer
      (insert-file-contents inbox)
      (should (string-blank-p (buffer-string))))))

(ert-deftest mediant-menu-status-before-title ()
  (mediant-menu-test--with-files
    (org-capture nil "z")
    (cl-letf (((symbol-function 'completing-read) (lambda (&rest _) "Oppgave")))
      (execute-kbd-macro (kbd "C-c m s RET")))
    (insert "Test")
    (should (equal (buffer-string) "* TODO Test\n"))
    (mediant-menu--set-status nil)
    (should (equal (buffer-string) "* Test\n"))
    (org-capture-kill)))

(ert-deftest mediant-menu-existing-entry ()
  (mediant-menu-test--with-files
    (goto-char (point-max))
    (insert "* Oppgave\n:PROPERTIES:\n:OTHER: keep\n:END:\n<2027-01-02>\n")
    (forward-line -1)
    (cl-letf (((symbol-function 'mediant-org-agenda--read-rule) (lambda (_) "FREQ=WEEKLY"))
              ((symbol-function 'org-read-date) (lambda (&rest _) (encode-time 0 0 7 2 1 2027))))
      (execute-kbd-macro (kbd "C-c m e r RET")))
    (should (equal (org-entry-get nil "EARLIEST") "2027-01-02"))
    (should (equal (org-entry-get nil "RRULE") "FREQ=WEEKLY"))
    (mediant-menu--plan (lambda () (interactive) (org-schedule nil "2027-01-04")) "SCHEDULED")
    (execute-kbd-macro (kbd "C-c m E RET"))
    (should-not (org-entry-get nil "EARLIEST"))
    (should (equal (org-entry-get nil "OTHER") "keep"))
    (let ((stamps (mediant--entry-stamps (car (last (mediant--source-entries))))))
      (should (= 2 (length stamps)))
      (should-not (mediant--stamp-rule (car stamps)))
      (should (mediant--stamp-rule (cadr stamps))))))

(ert-deftest mediant-menu-stale-project ()
  (mediant-menu-test--with-files
    (with-temp-file inbox (insert "* Original\n"))
    (org-capture nil "z")
    (insert "Test")
    (cl-letf (((symbol-function 'completing-read)
               (lambda (_prompt choices &rest _)
                 (with-current-buffer (find-buffer-visiting work) (insert "Endret"))
                 (caar choices))))
      (should-error (mediant-menu--refile) :type 'user-error))
    (should org-capture-mode)
    (org-capture-kill)))

(provide 'mediant-menu-test)
;;; mediant-menu-test.el ends here
