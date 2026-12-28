;;; mediant-menu.el --- Mediant fields in Org and capture buffers -*- lexical-binding: t; -*-

;;; Code:

(require 'mediant-edit)
(require 'org-capture)
(require 'org-refile)
(require 'transient)

(defvar-local mediant--source nil)
(declare-function mediant-refresh "mediant" ())
(declare-function mediant--refresh "mediant" (automatic))
(defvar mediant-menu--agenda nil "Originating agenda while editing a row in the background.")
(defvar org-time-was-given)
(defvar org-end-time-was-given)

(defun mediant-menu--inbox ()
  "Locate inbox.org alongside the current source, or in Org's directory."
  (let* ((source (or mediant--source mediant-sources (current-buffer)))
         (path (cond ((bufferp source) (buffer-file-name source))
                     ((stringp source) source)
                     (t (or (cl-find-if (lambda (file) (equal (file-name-nondirectory file) "inbox.org"))
                                        source)
                            (car source))))))
    (expand-file-name "inbox.org" (cond ((not path) org-directory)
                                       ((file-directory-p path) path)
                                       (t (file-name-directory (expand-file-name path)))))))

(defun mediant-menu--update-agenda (origin &rest buffers)
  "Refresh the originating agenda ORIGIN and expose unsaved edits in BUFFERS."
  (when (and (buffer-live-p origin) (eq (buffer-local-value 'major-mode origin) 'mediant-mode))
    (with-current-buffer origin
      (dolist (buffer buffers)
        (when (and (buffer-live-p buffer) (buffer-modified-p buffer))
          (cl-pushnew buffer mediant--edited-sources)))
      (mediant-refresh))))

(defun mediant-menu--refresh ()
  "Refresh after ordinary capture.  Refiling refreshes after the move."
  (unless (or org-note-abort org-capture-is-refiling)
    (mediant-menu--update-agenda (org-capture-get :original-buffer) (org-capture-get :buffer))))

;;;###autoload
(defun mediant-capture (&optional templates)
  "Open a plain Org capture in inbox.org.  With a prefix, use personal TEMPLATES."
  (interactive "P")
  (if templates (org-capture)
    (let* ((file (mediant-menu--inbox))
           (live (find-buffer-visiting file))
           (org-capture-templates-contexts nil)
           (org-capture-templates
            `(("m" "Mediant" entry (file ,file) "* %?"
               :no-save ,(and live (buffer-modified-p live))
               :after-finalize mediant-menu--refresh))))
      (org-capture nil "m"))))

(defun mediant-menu--entry ()
  "Read the current heading, including Mediant keywords unknown to Org."
  (save-excursion
    (org-back-to-heading t)
    (mediant--read-entry (org-element-at-point))))

(defun mediant-menu--set-status (new)
  "Set NEW or remove the status without advancing any plan."
  (save-excursion
    (org-back-to-heading t)
    (let* ((entry (mediant-menu--entry))
           (old (mediant--entry-state entry)))
      (when (and (not old) (org-get-todo-state))
        (user-error "Overskriften har en egendefinert Org-status"))
      (atomic-change-group
        (cond
         ((and old new) (mediant--write-status entry new))
         ((or old new)
          (looking-at org-outline-regexp-bol)
          (goto-char (match-end 0))
          (if new (insert-before-markers new " ")
            (delete-char (length old))
            (when (eq (char-after) ?\s) (delete-char 1)))))))))

(defun mediant-menu--status ()
  "Choose a task status for the current heading."
  (interactive)
  (mediant-menu--set-status (mediant--read-status "Status (tomt felt fjerner status): ")))

(defun mediant-menu--put (key value)
  "Set or clear the local KEY with a single-line VALUE."
  (when (and value (string-match-p "[\r\n]" value))
    (user-error "Bruk én linje"))
  (save-excursion
    (org-back-to-heading t)
    (if (and value (not (string-blank-p value)))
        (org-entry-put nil key value)
      (org-entry-delete nil key))))

(defconst mediant-menu--project-modes
  '(("Manuell – du velger neste handling" . "explicit")
    ("Parallell – alle tilgjengelige oppgaver blir neste handlinger" . "parallel")
    ("Sekvensiell – følg rekkefølgen i dokumentet" . "sequential"))
  "Project choices and their execution modes.")

(defun mediant-menu--project-label ()
  "Describe the local project setting or offer to create a project."
  (if (equal (org-entry-get nil "PROJECT") "t")
      (concat "Prosjektmodus · "
              (pcase (org-entry-get nil "PROJECT-MODE")
                ("parallel" "Parallell")
                ("sequential" "Sekvensiell")
                ((or 'nil "explicit") "Manuell")
                (_ "Ukjent")))
    "Gjør til prosjekt"))

(defun mediant-menu--project ()
  "Designate a project and choose its execution mode independently of status."
  (interactive)
  (let* ((choices (if (equal (org-entry-get nil "PROJECT") "t")
                      (append mediant-menu--project-modes '(("Gjør om til vanlig oppføring" . nil)))
                    mediant-menu--project-modes))
         (choice (completing-read (concat (mediant-menu--project-label) ": ") choices nil t))
         (selected (assoc choice choices)))
    (when selected
      (let ((mode (cdr selected)))
        (atomic-change-group
          (mediant-menu--put "PROJECT" (and mode "t"))
          (mediant-menu--put "PROJECT-MODE" (unless (equal mode "explicit") mode)))))))

(defun mediant-menu--earliest (clear)
  "Choose a local release date with optional time, or CLEAR it."
  (interactive "P")
  (mediant-menu--put
   "EARLIEST"
   (unless clear
     (let* ((org-time-was-given nil)
            (org-end-time-was-given nil)
            (time (org-read-date nil t nil "Tidligst (dato og ev. klokkeslett)")))
       (when org-end-time-was-given (user-error "Tidligst har bare ett tidspunkt"))
       (format-time-string (if org-time-was-given "%Y-%m-%d %H:%M" "%Y-%m-%d") time)))))

(defun mediant-menu--plan (command field)
  "Run planning COMMAND for FIELD without transferring a bare event rule."
  (save-excursion
    (org-back-to-heading t)
    (let ((rule (org-entry-get nil "RRULE"))
          (mark-active nil))
      (atomic-change-group
        (when rule
          (cond
           ((or (org-entry-get nil "SCHEDULED") (org-entry-get nil "DEADLINE"))
            (cond ((not (org-entry-get nil field))
                   (user-error "Fjern gjentakelsen før du legger til en ny planleggingsdato"))
                  ((equal current-prefix-arg '(4))
                   (unless (y-or-n-p "Fjerne datoen og gjentakelsen? ") (user-error "Avbrutt"))
                   (mediant-set-rrule nil))))
           ((not (equal current-prefix-arg '(4)))
            (save-restriction
              (narrow-to-region (point) (save-excursion (outline-next-heading) (point)))
              (let* ((series (mediant-org-agenda--series (org-element-parse-buffer)))
                     (key (concat (nth 2 (car series)) "RRULE")))
                (unless (and (= (length series) 1) (not (org-entry-get nil key))
                             (mediant-org-agenda--parse-rule rule))
                  (user-error "Kan ikke knytte regelen til én hendelse"))
                (org-entry-put nil key rule)
                (org-entry-delete nil "RRULE"))))))
        (call-interactively command)))))

(defun mediant-menu--waiting ()
  "Set a waiting contact and mark the task Waiting.  Empty input removes the name."
  (interactive)
  (let ((name (string-trim (read-string "Venter på: " (org-entry-get nil "WAITING_FOR")))))
    (atomic-change-group
      (unless (string-empty-p name) (mediant-menu--set-status "WAITING"))
      (mediant-menu--put "WAITING_FOR" name))))

(defun mediant-menu--sources ()
  "Use the originating agenda's sources, or the current Org setup."
  (let* ((origin (and (bound-and-true-p org-capture-mode)
                      (org-capture-get :original-buffer 'local)))
         (base (or (buffer-base-buffer) (current-buffer)))
         (source (or (and mediant-menu--agenda
                          (buffer-local-value 'mediant--source mediant-menu--agenda))
                     (and (buffer-live-p origin)
                          (buffer-local-value 'mediant--source origin))
                     mediant-sources (org-agenda-files) base)))
    (let ((buffers (cl-adjoin base (mediant--source-buffers source))))
      (if (and (buffer-live-p origin) (with-current-buffer origin (derived-mode-p 'org-mode)))
          (cl-adjoin origin buffers)
        buffers))))

(defun mediant-menu--projects ()
  "List distinct file-backed project destinations outside this subtree."
  (let ((base (or (buffer-base-buffer) (current-buffer)))
        (beg (save-excursion (org-back-to-heading t) (point)))
        (end (save-excursion (org-end-of-subtree t t) (point)))
        choices)
    (dolist (buffer (mediant-menu--sources))
      (with-current-buffer buffer
        (when buffer-file-name
          (dolist (entry (mediant--source-entries))
            (let ((pos (mediant--entry-start entry)))
              (when (and (mediant--entry-project entry)
                         (not (and (eq base buffer) (<= beg pos) (< pos end))))
                (push (cons (format "%s · %s:%d" (mediant--entry-title entry)
                                    (buffer-name) (line-number-at-pos pos t))
                            entry)
                      choices)))))))
    (nreverse choices)))

(defun mediant-menu--refile ()
  "Choose a project, then finish capture if needed and refile the subtree."
  (interactive)
  (when (and (bound-and-true-p org-capture-mode)
             (not (eq (org-capture-get :type 'local) 'entry)))
    (user-error "Bare hele overskrifter kan flyttes"))
  (let* ((origin (and (bound-and-true-p org-capture-mode)
                      (org-capture-get :original-buffer 'local)))
         (heading (mediant-menu--entry))
         (projects (or (mediant-menu--projects) (user-error "Fant ingen prosjekter")))
         (entry (cdr (assoc (completing-read "Flytt til prosjekt: " projects nil t) projects)))
         (target (mediant--verified-source entry))
         (base (or (buffer-base-buffer) (current-buffer)))
         (source (set-marker (make-marker) (save-excursion (org-back-to-heading t) (point)) base))
         (parent (with-current-buffer target (copy-marker (mediant--entry-start entry))))
         (org-capture-is-refiling (bound-and-true-p org-capture-mode)))
    (mediant--verified-source heading)
    (with-current-buffer base
      (barf-if-buffer-read-only)
      (mediant--check-disk base))
    (with-current-buffer target
      (barf-if-buffer-read-only)
      (mediant--check-disk target))
    (when org-capture-is-refiling
      ;; Keep the source alive until Org has moved the captured subtree.
      (setq org-capture-current-plist (plist-put org-capture-current-plist :kill-buffer nil))
      (org-capture-finalize))
    (with-current-buffer target
      (org-with-wide-buffer
       (goto-char parent)
       (unless (and (org-at-heading-p) (equal (org-entry-get nil "PROJECT") "t")
                    (equal (mediant--entry-title entry) (mediant--entry-title (mediant-menu--entry))))
         (user-error "Prosjektet er endret"))))
    (with-current-buffer base
      (org-with-wide-buffer
       (goto-char source)
       (unless (and (org-at-heading-p)
                    (equal (mediant--entry-title heading) (mediant--entry-title (mediant-menu--entry))))
         (user-error "Overskriften er endret"))
       (let ((mark-active nil))
         (org-refile nil nil (list (mediant--entry-title entry)
                                   (buffer-file-name target) nil parent)))))
    (if mediant-menu--agenda
        (with-current-buffer mediant-menu--agenda (cl-pushnew target mediant--edited-sources))
      (mediant-menu--update-agenda origin target base))
    (message "Flyttet til %s. Lagre endringene i %s"
             (mediant--entry-title entry)
             (mapconcat #'buffer-name (delete-dups (list target base)) " og "))))

(defun mediant-menu--agenda-scope ()
  "Pin the heading and exact source position selected in the agenda."
  (let* ((row (get-text-property (line-beginning-position) 'mediant-target))
         (source (mediant--verified-source row)))
    (with-current-buffer source
      (org-with-wide-buffer
       (goto-char (mediant--location-start row))
       (cons (mediant-menu--entry) (point-marker))))))

(defun mediant-menu--at-source (fn &rest args)
  "Run FN with ARGS at the pinned position without displaying its buffer."
  (if-let* ((scope (transient-scope 'mediant-menu)))
      (let* ((heading (car scope))
             (source (mediant--verified-source heading))
             (mediant-menu--agenda (current-buffer))
             (line (line-number-at-pos)))
        (prog1
            (with-current-buffer source
              (org-with-wide-buffer
               (goto-char (cdr scope))
               (let ((mark-active nil))
                 (apply fn args))))
          (unless (= (mediant--entry-tick heading) (buffer-chars-modified-tick source))
            (setf (mediant--entry-tick heading) (buffer-chars-modified-tick source))
            (cl-pushnew source mediant--edited-sources)
            (mediant--refresh t)
            (unless (eq this-command 'mediant-menu--refile)
              (mediant--follow-edit heading line)))))
    (apply fn args)))

(defun mediant-menu--edit (fn &rest args)
  "Run a menu command or its interactive specification at the source."
  (mediant-menu--at-source
   (lambda ()
     (when mediant-menu--agenda
       (barf-if-buffer-read-only)
       (mediant--check-disk (current-buffer)))
     (apply fn args))))

(defun mediant-menu--label (label key)
  "Show LABEL and the current local value for KEY."
  (mediant-menu--at-source #'mediant-menu--source-label label key))

(defun mediant-menu--source-label (label key)
  "Read KEY at the current Org entry and format its LABEL."
  (let ((value (pcase key
                 ('status (mediant--status-label (mediant--entry-state (mediant-menu--entry))))
                 (_ (org-entry-get nil key)))))
    (if value (concat label " · " (truncate-string-to-width value 29 nil nil "…")) label)))

(defun mediant-menu--remove-plan (command field)
  "Remove FIELD using COMMAND's native prefix argument."
  (let ((current-prefix-arg '(4)))
    (mediant-menu--plan command field)))

(defvar-local mediant-menu--context-cache nil)

(defun mediant-menu--context ()
  "Resolve the selected series once per position and source revision."
  (let ((key (cons (buffer-chars-modified-tick) (point))))
    (unless (equal key (car mediant-menu--context-cache))
      (let* ((entry (save-excursion
                      (save-restriction
                        (org-back-to-heading t)
                        (narrow-to-region (point) (save-excursion (outline-next-heading) (point)))
                        (car (mediant--source-entries t)))))
             (stamps (and entry (mediant--entry-stamps entry)))
             (plans (cl-remove-if (lambda (s) (eq (mediant--stamp-kind s) 'event)) stamps))
             (events (cl-remove-if-not (lambda (s) (eq (mediant--stamp-kind s) 'event)) stamps))
             (candidates (or plans stamps))
             (stamp (or (cl-find-if (lambda (s) (and (<= (mediant--stamp-start s) (point))
                                                     (< (point) (mediant--stamp-end s)))) stamps)
                        (unless (cdr candidates) (car candidates))))
             (rule (and stamp (mediant--stamp-rule stamp)))
             (repeating (and stamp (mediant--stamp-repeating stamp)))
             (task (and (memq stamp plans) entry (mediant--entry-state entry))))
        (setq mediant-menu--context-cache
              (cons key
                    (list :events events
                          :event (if (memq stamp events) stamp (unless (cdr events) (car events)))
                          :earliest (org-entry-get nil "EARLIEST")
                          :scheduled (org-entry-get nil "SCHEDULED")
                          :deadline (org-entry-get nil "DEADLINE")
                          :repeat (and stamp (or rule (not repeating))
                                       (not (string-match-p ">--<" (mediant--stamp-raw stamp)))
                                       (or (not (memq stamp plans)) (not (cdr plans))))
                          :rule rule :series repeating
                          :until (and repeating (mediant--stamp-until stamp))
                          :skip (and task rule)
                          :skipping (and task rule (mediant--stamp-skip-missed stamp))
                          :annual (and stamp (mediant--annual-event-p stamp entry))
                          :years (and stamp (mediant--stamp-years stamp)))))))
    (cdr mediant-menu--context-cache)))

(defun mediant-menu--option (key)
  "Read KEY for the selected entry, including from the agenda."
  (plist-get (mediant-menu--at-source #'mediant-menu--context) key))

(defun mediant-menu--event-label (stamp)
  "Show the date and time of event STAMP."
  (let ((start (mediant--stamp-time stamp))
        (end (mediant--stamp-end-time stamp)))
    (concat (mediant--short-date (mediant-org-agenda--abs-to-iso (mediant--stamp-first stamp)))
            (when start (concat " " (mediant--clock-label start)))
            (if (string-match-p ">--<" (mediant--stamp-raw stamp))
                (concat " – " (mediant--short-date (mediant-org-agenda--abs-to-iso (mediant--stamp-last stamp)))
                        (when end (concat " " (mediant--clock-label end))))
              (when (and end (not (equal start end))) (concat "–" (mediant--clock-label end)))))))

(defun mediant-menu--event ()
  "Edit the selected event or add one below the heading metadata."
  (interactive)
  (let* ((context (mediant-menu--context))
         (events (plist-get context :events))
         (event (or (plist-get context :event)
                    (when events
                      (let ((choices (cl-loop for stamp in events for i from 1
                                              collect (cons (format "%d. %s" i (mediant-menu--event-label stamp))
                                                            stamp))))
                        (or (cdr (assoc (completing-read "Skjer: " choices nil t) choices))
                            (user-error "Velg en hendelse")))))))
    (save-excursion
      (save-restriction
        (org-back-to-heading t)
        (narrow-to-region (point) (save-excursion (outline-next-heading) (point)))
        (atomic-change-group
          (if (not event)
              (progn
                (org-end-of-meta-data)
                (unless (bolp) (insert "\n"))
                (insert "\n")
                (backward-char)
                (org-time-stamp nil))
            (goto-char (mediant--stamp-start event))
            (org-time-stamp nil)
            (goto-char (mediant--stamp-start event))
            (let* ((updated (plist-get (mediant-menu--context) :event))
                   (old (mediant--stamp-signature event))
                   (new (and updated (mediant--stamp-signature updated))))
              (unless (and updated (= (point) (mediant--stamp-start updated)))
                (user-error "Kan ikke bekrefte hendelsen"))
              (unless (equal old new)
                (when (cl-some (lambda (other)
                                 (and (not (eq other event))
                                      (member (mediant--stamp-signature other) (list old new))))
                               events)
                  (user-error "Flere hendelser med samme tidspunkt"))
                (mediant--rename-scope (mediant--stamp-scope event) (mediant--stamp-scope updated))))))))))

(defconst mediant-menu--patterns
  '(("Hver dag" . "FREQ=DAILY") ("Hver uke" . "FREQ=WEEKLY")
    ("Annenhver uke" . "FREQ=WEEKLY;INTERVAL=2") ("Hver måned" . "FREQ=MONTHLY")
    ("Hvert år" . "FREQ=YEARLY")))

(defun mediant-menu--repeat ()
  "Choose a common pattern or open the detailed pattern editor."
  (interactive)
  (let* ((current (mediant-property-get "RRULE"))
         (choice (completing-read "Gjenta: " (append (mapcar #'car mediant-menu--patterns)
                                                      '("Flere valg…")) nil t)))
    (unless (string-empty-p choice)
      (mediant-set-rrule (if (equal choice "Flere valg…")
                             (mediant-org-agenda--read-rule current)
                           (cdr (assoc choice mediant-menu--patterns)))))))

(defun mediant-menu--until ()
  "Choose an inclusive last day, storing the next calendar day as the cutoff."
  (interactive)
  (let ((last (mediant-org-agenda--iso-to-abs (org-read-date nil nil nil "Gjenta til og med"))))
    (mediant-set-series-until (mediant-org-agenda--abs-to-iso (1+ last)))))

;;;###autoload
(transient-define-prefix mediant-menu ()
  "Rediger oppføringen ved punkt fra Mediant, Org eller org-capture."
  :refresh-suffixes t
  [["Oppføring" :advice* mediant-menu--edit
    ("s" (lambda () (mediant-menu--label "Status" 'status)) mediant-menu--status :transient t)
    ("w" (lambda () (mediant-menu--label "Venter på" "WAITING_FOR")) mediant-menu--waiting :transient t)
    ("j" (lambda () (mediant-menu--at-source #'mediant-menu--project-label))
     mediant-menu--project :transient t)
    ("t" "Etiketter" org-set-tags-command :transient t)
    ("!" "Prioritet" org-priority :transient t)]
   ["Datoer" :advice* mediant-menu--edit
    ("e" (lambda () (mediant-menu--label "Tidligst" "EARLIEST")) mediant-menu--earliest :transient t)
    ("E" "Fjern tidligst" (lambda () (interactive) (mediant-menu--earliest t))
     :if (lambda () (mediant-menu--option :earliest)) :transient t)
    ("p" (lambda () (mediant-menu--label "Planlagt" "SCHEDULED"))
     (lambda () (interactive) (mediant-menu--plan #'org-schedule "SCHEDULED")) :transient t)
    ("P" "Fjern planlagt dato" (lambda () (interactive) (mediant-menu--remove-plan #'org-schedule "SCHEDULED"))
     :if (lambda () (mediant-menu--option :scheduled)) :transient t)
    ("f" (lambda () (mediant-menu--label "Frist" "DEADLINE"))
     (lambda () (interactive) (mediant-menu--plan #'org-deadline "DEADLINE")) :transient t)
    ("F" "Fjern frist" (lambda () (interactive) (mediant-menu--remove-plan #'org-deadline "DEADLINE"))
     :if (lambda () (mediant-menu--option :deadline)) :transient t)
    ("a" (lambda () (if-let* ((event (mediant-menu--option :event)))
                        (concat "Skjer · " (mediant-menu--event-label event))
                      "Skjer"))
     mediant-menu--event :transient t)
    ("A" "Sett inn ved punkt" org-time-stamp :if-derived org-mode)]
   ["Gjentakelse" :advice* mediant-menu--edit
    :if (lambda () (or (mediant-menu--option :repeat) (mediant-menu--option :series)))
    ("r" (lambda ()
           (if-let* ((rule (mediant-menu--option :rule)))
               (or (car (cl-find rule mediant-menu--patterns :key
                                 (lambda (pair) (mediant-org-agenda--parse-rule (cdr pair))) :test #'equal))
                   "Endre gjentakelse")
             "Gjenta"))
     mediant-menu--repeat :if (lambda () (mediant-menu--option :repeat)) :transient t)
    ("R" "Fjern gjentakelse" (lambda () (interactive) (mediant-set-rrule nil))
     :if (lambda () (mediant-menu--option :rule)) :transient t)
    ("u" (lambda () (if-let* ((until (mediant-menu--option :until)))
                        (concat "Til og med " (mediant-org-agenda--abs-to-iso (1- until)))
                      "Gjenta til og med"))
     mediant-menu--until :if (lambda () (mediant-menu--option :series)) :transient t)
    ("U" "Fjern sluttdato" (lambda () (interactive) (mediant-set-series-until nil))
     :if (lambda () (mediant-menu--option :until)) :transient t)
    ("m" (lambda () (if (mediant-menu--option :skipping) "Behold rytmen" "Hopp over passerte datoer"))
     mediant-toggle-skip-missed :if (lambda () (mediant-menu--option :skip)) :transient t)
    ("y" (lambda () (if (mediant-menu--option :years) "Skjul antall år" "Vis antall år"))
     mediant-toggle-show-years :if (lambda () (mediant-menu--option :annual)) :transient t)
    ("n" "Notat til forekomst" mediant-set-occurrence-note :if (lambda () (mediant-menu--option :series)))
    ("x" "Endre forekomst" mediant-set-exception :if (lambda () (mediant-menu--option :series)))]]
  [["Plassering" :advice* mediant-menu--edit
    ("l" (lambda () (if (bound-and-true-p org-capture-mode)
                         "Fullfør og flytt til prosjekt" "Flytt til prosjekt")) mediant-menu--refile)]
   ["Tilbake"
    ("q" "Lukk menyen" transient-quit-one)
    ("RET" (lambda () (if (derived-mode-p 'mediant-mode) "Tilbake til agendaen" "Fortsett å skrive"))
     transient-quit-one)]]
  (interactive)
  (cond ((derived-mode-p 'mediant-mode)
         (transient-setup 'mediant-menu nil nil :scope (mediant-menu--agenda-scope)))
        ((and (derived-mode-p 'org-mode) (not (org-before-first-heading-p)))
         (transient-setup 'mediant-menu))
        (t (user-error "Velg en Org-overskrift"))))

(provide 'mediant-menu)
;;; mediant-menu.el ends here
