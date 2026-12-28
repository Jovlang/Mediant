;;; mediant-menu.el --- Mediant fields in Org and capture buffers -*- lexical-binding: t; -*-

;;; Code:

(require 'mediant-edit)
(require 'org-capture)
(require 'org-refile)
(require 'transient)

(defvar-local mediant--source nil)
(declare-function mediant-refresh "mediant" ())
(declare-function mediant--view-sources "mediant" ())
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
        (user-error (mediant--text 'custom-status)))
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
  (mediant-menu--set-status (mediant--read-status (mediant--text 'change-status))))

(defun mediant-menu--put (key value)
  "Set or clear the local KEY with a single-line VALUE."
  (when (and value (string-match-p "[\r\n]" value))
    (user-error (mediant--text 'single-line)))
  (save-excursion
    (org-back-to-heading t)
    (if (and value (not (string-blank-p value)))
        (org-entry-put nil key value)
      (org-entry-delete nil key))))

(defconst mediant-menu--project-modes
  '((manual-choice . "explicit")
    (parallel-choice . "parallel")
    (sequential-choice . "sequential"))
  "Project choices and their execution modes.")

(defun mediant-menu--project-label ()
  "Describe the local project setting or offer to create a project."
  (if (equal (org-entry-get nil "PROJECT") "t")
      (concat (mediant--text 'project-mode)
              (pcase (org-entry-get nil "PROJECT-MODE")
                ("parallel" (mediant--text 'parallel))
                ("sequential" (mediant--text 'sequential))
                ((or 'nil "explicit") (mediant--text 'manual))
                (_ (mediant--text 'unknown))))
    (mediant--text 'make-project)))

(defun mediant-menu--project ()
  "Designate a project and choose its execution mode independently of status."
  (interactive)
  (let* ((choices (if (equal (org-entry-get nil "PROJECT") "t")
                      (append (mediant--choices mediant-menu--project-modes) (list (list (mediant--text 'unproject))))
                    (mediant--choices mediant-menu--project-modes)))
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
            (time (org-read-date nil t nil (mediant--text 'earliest-prompt))))
       (when org-end-time-was-given (user-error (mediant--text 'one-time)))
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
                   (user-error (mediant--text 'remove-first)))
                  ((equal current-prefix-arg '(4))
                   (unless (y-or-n-p (mediant--text 'remove-date)) (user-error (mediant--text 'abort)))
                   (mediant-set-rrule nil))))
           ((not (equal current-prefix-arg '(4)))
            (save-restriction
              (narrow-to-region (point) (save-excursion (outline-next-heading) (point)))
              (let* ((series (mediant-org-agenda--series (org-element-parse-buffer)))
                     (key (concat (nth 2 (car series)) "RRULE")))
                (unless (and (= (length series) 1) (not (org-entry-get nil key))
                             (mediant-org-agenda--parse-rule rule))
                  (user-error (mediant--text 'no-rule)))
                (org-entry-put nil key rule)
                (org-entry-delete nil "RRULE"))))))
        (call-interactively command)))))

(defun mediant-menu--waiting ()
  "Set the waiting contact.  Empty input removes the name."
  (interactive)
  (let ((name (string-trim (read-string (mediant--text 'waiting-prompt) (org-entry-get nil "WAITING_FOR")))))
    (mediant-menu--put "WAITING_FOR" name)))

(defun mediant-menu--sources ()
  "Use the originating agenda's sources, or the current Org setup."
  (let* ((origin (and (bound-and-true-p org-capture-mode)
                      (org-capture-get :original-buffer 'local)))
         (base (or (buffer-base-buffer) (current-buffer)))
         (agenda (or mediant-menu--agenda
                     (and (buffer-live-p origin)
                          (eq (buffer-local-value 'major-mode origin) 'mediant-mode) origin)))
         (sources (if agenda (with-current-buffer agenda (mediant--view-sources))
                    (mediant--source-buffers (or mediant-sources (org-agenda-files) base)))))
    (let ((buffers (cl-adjoin base sources)))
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

(defun mediant-menu--refile-targets ()
  "Snapshot Org refile targets outside the selected subtree.
Without configured targets, offer loaded files and their headings."
  (let* ((base (or (buffer-base-buffer) (current-buffer)))
         (beg (save-excursion (org-back-to-heading t) (point)))
         (end (save-excursion (org-end-of-subtree t t) (point)))
         (org-refile-use-cache nil)
         (org-refile-use-outline-path (if org-refile-targets org-refile-use-outline-path 'file))
         (org-refile-targets
          (or org-refile-targets
              (list (cons (delq nil (mapcar #'buffer-file-name (mediant-menu--sources)))
                          '(:regexp . "^\\*+[ \t]")))))
         choices)
    (pcase-dolist (`(,label ,file ,_ ,pos) (org-refile-get-targets base))
      (when-let* ((buffer (and file (find-buffer-visiting file))))
        (unless (and pos (eq base buffer) (<= beg pos) (< pos end))
          (with-current-buffer buffer
            (org-with-wide-buffer
             (if pos
                 (progn
                   (goto-char pos)
                   (push (cons (format "%s · %s:%d" label (buffer-name) (line-number-at-pos))
                               (mediant-menu--entry))
                         choices))
               (push (cons (buffer-name)
                           (make-mediant--location :buffer buffer :tick (buffer-chars-modified-tick)
                                                   :title (buffer-name)))
                     choices)))))))
    (nreverse choices)))

(defun mediant-menu--org-refile ()
  "Move the current subtree to an Org refile target."
  (interactive)
  (mediant-menu--refile t))

(defun mediant-menu--refile (&optional general)
  "Choose a project or, when GENERAL, an Org refile target and move the subtree."
  (interactive)
  (when (and (bound-and-true-p org-capture-mode)
             (not (eq (org-capture-get :type 'local) 'entry)))
    (user-error (mediant--text 'whole)))
  (let* ((origin (and (bound-and-true-p org-capture-mode)
                      (org-capture-get :original-buffer 'local)))
         (heading (mediant-menu--entry))
         (choices (or (if general (mediant-menu--refile-targets) (mediant-menu--projects))
                      (user-error (mediant--text (if general 'no-targets 'no-projects)))))
         (prompt (mediant--text (if general 'refile-prompt 'move-prompt)))
         (entry (cdr (assoc (completing-read prompt choices nil t) choices)))
         (target (mediant--verified-source entry))
         (base (or (buffer-base-buffer) (current-buffer)))
         (source (set-marker (make-marker) (save-excursion (org-back-to-heading t) (point)) base))
         (parent (and (mediant--location-start entry)
                      (with-current-buffer target (copy-marker (mediant--location-start entry)))))
         (agenda (or mediant-menu--agenda
                     (and (buffer-live-p origin)
                          (eq (buffer-local-value 'major-mode origin) 'mediant-mode) origin)))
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
    (when parent
      (with-current-buffer target
        (org-with-wide-buffer
         (goto-char parent)
         (unless (and (org-at-heading-p) (or general (equal (org-entry-get nil "PROJECT") "t"))
                      (equal (mediant--location-title entry) (mediant--entry-title (mediant-menu--entry))))
           (user-error (mediant--text (if general 'changed-heading 'changed-project)))))))
    ;; Finalizing capture may have saved the new heading.  Check both
    ;; buffers now, immediately before Org moves the subtree.
    (let ((auto-save (and agenda (mediant--can-auto-save-p base)
                          (mediant--can-auto-save-p target))))
      (with-current-buffer base
        (org-with-wide-buffer
         (goto-char source)
         (unless (and (org-at-heading-p)
                      (equal (mediant--entry-title heading) (mediant--entry-title (mediant-menu--entry))))
           (user-error (mediant--text 'changed-heading)))
         (let ((mark-active nil))
           (org-refile nil nil (list (mediant--location-title entry)
                                     (buffer-file-name target) nil parent)))))
      (let ((buffers (delete-dups (list target base))))
        (when agenda
          (with-current-buffer agenda
            (mediant--finish-edit buffers auto-save org-capture-is-refiling)))
        (message (mediant--text (if auto-save 'moved-saved 'moved))
                 (mediant--location-title entry)
                 (mapconcat #'buffer-name buffers (mediant--text 'and)))))))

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
             (auto-save (mediant--can-auto-save-p source))
             (mediant-menu--agenda (current-buffer))
             (line (line-number-at-pos)))
        (prog1
            (with-current-buffer source
              (org-with-wide-buffer
               (goto-char (cdr scope))
               (let ((mark-active nil))
                 (apply fn args))))
          ;; Refiling handles both buffers together.
          (unless (or (memq this-command '(mediant-menu--refile mediant-menu--org-refile))
                      (= (mediant--entry-tick heading) (buffer-chars-modified-tick source)))
            (mediant--finish-edit (list source) auto-save)
            (setf (mediant--entry-tick heading) (buffer-chars-modified-tick source))
            (mediant--follow-edit heading line))))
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
                    (list :waiting (and entry (equal (mediant--entry-state entry) "WAITING"))
                          :events events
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
                        (or (cdr (assoc (completing-read (mediant--text 'event-prompt) choices nil t) choices))
                            (user-error (mediant--text 'select-event))))))))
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
                (user-error (mediant--text 'verify-event)))
              (unless (equal old new)
                (when (cl-some (lambda (other)
                                 (and (not (eq other event))
                                      (member (mediant--stamp-signature other) (list old new))))
                               events)
                  (user-error (mediant--text 'duplicate)))
                (mediant--rename-scope (mediant--stamp-scope event) (mediant--stamp-scope updated))))))))))

(defconst mediant-menu--patterns
  '((daily . "FREQ=DAILY") (weekly . "FREQ=WEEKLY")
    (fortnight . "FREQ=WEEKLY;INTERVAL=2") (monthly . "FREQ=MONTHLY")
    (yearly . "FREQ=YEARLY")))

(defun mediant-menu--repeat ()
  "Choose a common pattern or open the detailed pattern editor."
  (interactive)
  (let* ((current (mediant-property-get "RRULE"))
         (patterns (mediant--choices mediant-menu--patterns))
         (more (mediant--text 'more))
         (choice (completing-read (mediant--text 'repeat-prompt)
                                  (append (mapcar #'car patterns) (list more)) nil t)))
    (unless (string-empty-p choice)
      (mediant-set-rrule (if (equal choice more)
                             (mediant-org-agenda--read-rule current)
                           (cdr (assoc choice patterns)))))))

(defun mediant-menu--until ()
  "Choose an inclusive last day, storing the next calendar day as the cutoff."
  (interactive)
  (let ((last (mediant-org-agenda--iso-to-abs (org-read-date nil nil nil (mediant--text 'until)))))
    (mediant-set-series-until (mediant-org-agenda--abs-to-iso (1+ last)))))

;;;###autoload
(transient-define-prefix mediant-menu ()
  "Rediger oppføringen ved punkt fra Mediant, Org eller org-capture."
  :refresh-suffixes t
  [[:description (lambda () (mediant--text 'entry)) :advice* mediant-menu--edit
    ("s" (lambda () (mediant-menu--label (mediant--text 'status) 'status)) mediant-menu--status :transient t)
    ("w" (lambda () (mediant-menu--label (mediant--text 'waiting-for) "WAITING_FOR")) mediant-menu--waiting
     :if (lambda () (mediant-menu--option :waiting)) :transient t)
    ("j" (lambda () (mediant-menu--at-source #'mediant-menu--project-label))
     mediant-menu--project :transient t)
    ("t" (lambda () (mediant--text 'tags)) org-set-tags-command :transient t)
    ("!" (lambda () (mediant--text 'priority)) org-priority :transient t)]
   [:description (lambda () (mediant--text 'dates)) :advice* mediant-menu--edit
    ("e" (lambda () (mediant-menu--label (mediant--text 'earliest) "EARLIEST")) mediant-menu--earliest :transient t)
    ("E" (lambda () (mediant--text 'remove-earliest)) (lambda () (interactive) (mediant-menu--earliest t))
     :if (lambda () (mediant-menu--option :earliest)) :transient t)
    ("p" (lambda () (mediant-menu--label (mediant--text 'schedule) "SCHEDULED"))
     (lambda () (interactive) (mediant-menu--plan #'org-schedule "SCHEDULED")) :transient t)
    ("P" (lambda () (mediant--text 'remove-schedule)) (lambda () (interactive) (mediant-menu--remove-plan #'org-schedule "SCHEDULED"))
     :if (lambda () (mediant-menu--option :scheduled)) :transient t)
    ("f" (lambda () (mediant-menu--label (mediant--text 'due) "DEADLINE"))
     (lambda () (interactive) (mediant-menu--plan #'org-deadline "DEADLINE")) :transient t)
    ("F" (lambda () (mediant--text 'remove-due)) (lambda () (interactive) (mediant-menu--remove-plan #'org-deadline "DEADLINE"))
     :if (lambda () (mediant-menu--option :deadline)) :transient t)
    ("a" (lambda () (if-let* ((event (mediant-menu--option :event)))
                        (concat (mediant--text 'event) " · " (mediant-menu--event-label event))
                      (mediant--text 'event)))
     mediant-menu--event :transient t)
    ("A" (lambda () (mediant--text 'insert)) org-time-stamp :if-derived org-mode)]
   [:description (lambda () (mediant--text 'recurrence)) :advice* mediant-menu--edit
    :if (lambda () (or (mediant-menu--option :repeat) (mediant-menu--option :series)))
    ("r" (lambda ()
           (if-let* ((rule (mediant-menu--option :rule)))
               (or (car (cl-find rule (mediant--choices mediant-menu--patterns) :key
                                 (lambda (pair) (mediant-org-agenda--parse-rule (cdr pair))) :test #'equal))
                   (mediant--text 'change-repeat))
             (mediant--text 'repeat)))
     mediant-menu--repeat :if (lambda () (mediant-menu--option :repeat)) :transient t)
    ("R" (lambda () (mediant--text 'remove-repeat)) (lambda () (interactive) (mediant-set-rrule nil))
     :if (lambda () (mediant-menu--option :rule)) :transient t)
    ("u" (lambda () (if-let* ((until (mediant-menu--option :until)))
                        (concat (mediant--text 'through) (mediant-org-agenda--abs-to-iso (1- until)))
                      (mediant--text 'until)))
     mediant-menu--until :if (lambda () (mediant-menu--option :series)) :transient t)
    ("U" (lambda () (mediant--text 'remove-end)) (lambda () (interactive) (mediant-set-series-until nil))
     :if (lambda () (mediant-menu--option :until)) :transient t)
    ("m" (lambda () (if (mediant-menu--option :skipping) (mediant--text 'keep) (mediant--text 'skip)))
     mediant-toggle-skip-missed :if (lambda () (mediant-menu--option :skip)) :transient t)
    ("y" (lambda () (if (mediant-menu--option :years) (mediant--text 'hide-years) (mediant--text 'show-years)))
     mediant-toggle-show-years :if (lambda () (mediant-menu--option :annual)) :transient t)
    ("n" (lambda () (mediant--text 'note)) mediant-set-occurrence-note :if (lambda () (mediant-menu--option :series)))
    ("x" (lambda () (mediant--text 'edit-occurrence)) mediant-set-exception :if (lambda () (mediant-menu--option :series)))]]
  [[:description (lambda () (mediant--text 'location)) :advice* mediant-menu--edit
    ("g" (lambda () (mediant--text 'refile)) mediant-menu--org-refile)
    ("l" (lambda () (if (bound-and-true-p org-capture-mode)
                         (mediant--text 'finish) (mediant--text 'move))) mediant-menu--refile)]
   [:description (lambda () (mediant--text 'return))
    ("q" (lambda () (mediant--text 'close)) transient-quit-one)
    ("RET" (lambda () (if (derived-mode-p 'mediant-mode) (mediant--text 'agenda) (mediant--text 'continue)))
     transient-quit-one)]]
  [:hide (lambda () t) :advice* mediant-menu--edit
   ("C-c C-w" (lambda () (mediant--text 'refile)) mediant-menu--org-refile)]
  (interactive)
  (cond ((derived-mode-p 'mediant-mode)
         (transient-setup 'mediant-menu nil nil :scope (mediant-menu--agenda-scope)))
        ((and (derived-mode-p 'org-mode) (not (org-before-first-heading-p)))
         (transient-setup 'mediant-menu))
        (t (user-error (mediant--text 'select-heading)))))

(provide 'mediant-menu)
;;; mediant-menu.el ends here
