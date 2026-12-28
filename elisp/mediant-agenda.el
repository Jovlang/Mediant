;;; mediant-agenda.el --- Project stored dates onto local days -*- lexical-binding: t; -*-

;;; Code:

(require 'mediant-recurrence)

(defun mediant--inbox-items (entries)
  "Group unprocessed roots in inbox.org with their descendants in ENTRIES."
  (let (groups source inbox collecting)
    (dolist (entry entries)
      (unless (eq source (mediant--entry-buffer entry))
        (setq source (mediant--entry-buffer entry)
              inbox (equal (file-name-nondirectory (or (buffer-file-name source) "")) "inbox.org")
              collecting nil))
      (when inbox
        (when (= 1 (mediant--entry-level entry))
          (setq collecting (not (or (mediant--entry-state entry) (mediant--entry-custom-status entry)
                                    (mediant--entry-project entry) (mediant--entry-area entry)
                                    (mediant--entry-stamps entry))))
          (when collecting (push nil groups)))
        (when collecting (push entry (car groups)))))
    (mapcar #'nreverse (nreverse groups))))

(defun mediant--today ()
  "Return today's absolute local calendar day."
  (calendar-absolute-from-gregorian (calendar-current-date)))

(defun mediant--clock-label (minutes)
  "Format MINUTES since local midnight."
  (when minutes (format "%02d:%02d" (/ minutes 60) (% minutes 60))))

(defun mediant--row-time (stamp day)
  "Return the visible clock or interval for STAMP on DAY."
  (let ((start (and (= day (mediant--stamp-first stamp)) (mediant--clock-label (mediant--stamp-time stamp))))
        (end (and (equal day (mediant--stamp-last stamp)) (mediant--clock-label (mediant--stamp-end-time stamp)))))
    (cond ((and start end (not (equal start end))) (concat start "–" end))
          (start start)
          (end (concat "–" end)))))

(defun mediant--day-order (stamp day)
  "Order all-day events, untimed plans and timed starts on DAY."
  (or (and (= day (mediant--stamp-first stamp)) (mediant--stamp-time stamp))
      (if (eq (mediant--stamp-kind stamp) 'event) -2 -1)))

(defun mediant--week (stamps first &optional days)
  "Group STAMPS into DAYS starting at FIRST, defaulting to seven days."
  (let* ((end (+ first (or days 7)))
         (rows (cl-loop for stamp in stamps
                       if (and (eq (mediant--stamp-kind stamp) 'event)
                               (mediant--stamp-first stamp) (mediant--stamp-repeating stamp))
                       append (mediant--event-slots stamp first (1- end))
                       else collect stamp)))
    (cl-loop for day from first below end
           collect
           (cons day
                 (cl-stable-sort
                  (cl-loop for stamp in rows
                           for start = (mediant--stamp-first stamp)
                           when (and start (<= start day (or (mediant--stamp-last stamp) start)))
                           collect stamp)
                  #'< :key (lambda (stamp) (mediant--day-order stamp day)))))))

(cl-defstruct mediant--context entry state priority tags projects body boxes earliest blocked)

(defun mediant--entry-context (entry index)
  "Look up ENTRY in INDEX, including copies used for projected plans."
  (gethash (cons (mediant--entry-buffer entry) (mediant--entry-start entry)) index))

(defun mediant--contexts (entries now)
  "Derive availability and effective states in outline order at local NOW.
Keep the original entry in each context for source edits and history."
  (let ((index (make-hash-table :test 'equal))
        (started (make-hash-table :test 'eq)) parents)
    (dolist (entry entries index)
      (while (and parents
                  (let ((parent (car parents)))
                    (or (not (eq (mediant--entry-buffer entry) (mediant--entry-buffer parent)))
                        (<= (mediant--entry-level entry) (mediant--entry-level parent)))))
        (pop parents))
      (let* ((owner (cl-find-if #'mediant--entry-project parents))
             (parent (and owner (mediant--entry-context owner index)))
             (inherited (and parent (mediant--context-earliest parent)))
             (local (mediant--valid-earliest (mediant--entry-earliest entry)))
             (earliest (if (and local (string> local (or inherited ""))) local inherited))
             (blocked (and parent (or (mediant--context-blocked parent)
                                      (not (member (mediant--entry-state owner) '(nil "NEXT" "TODO"))))))
             (state (mediant--entry-state entry))
             (mode (and owner (not (mediant--entry-custom-status owner))
                        (mediant--entry-project-mode owner))))
        ;; A wait or deferred commitment occupies the first sequential slot.
        ;; Nested projects own their own actions and never consume that slot.
        (when (and mode (not blocked) (not (mediant--entry-project entry))
                   (member state '("WAITING" "TODO" "NEXT")))
          (when (and (equal state "TODO") (not (and earliest (string> earliest now)))
                     (or (equal mode "parallel")
                         (and (equal mode "sequential") (not (gethash owner started)))))
            (setq state "NEXT"))
          (puthash owner t started))
        (puthash (cons (mediant--entry-buffer entry) (mediant--entry-start entry))
                 (make-mediant--context
                  :entry entry :state state :earliest earliest :blocked blocked
                  :priority (mediant--entry-priority entry)
                  :body (mediant--entry-body entry) :boxes (mediant--entry-boxes entry)
                  :tags (delete-dups (append (mediant--entry-tags entry)
                                             (cl-loop for p in parents append (mediant--entry-tags p))
                                             (mediant--entry-file-tags entry) nil))
                  :projects (cl-loop for p in parents when (mediant--entry-project p)
                                     collect (mediant--entry-title p)))
                 index))
      (push entry parents))))

(cl-defstruct mediant--overview overdue deadlines calendar tasks later waiting someday done cancelled
              earliest availability contexts)

(defun mediant--valid-earliest (value)
  "Return VALUE if it is a local ISO date with an optional valid clock."
  (when (and value
             (string-match
              (rx bos (group (= 4 digit)) "-" (group (= 2 digit)) "-" (group (= 2 digit))
                  (optional " " (or (seq (any "01") digit) (seq "2" (any "0-3")))
                            ":" (any "0-5") digit) eos)
              value)
             (calendar-date-is-valid-p
              (mapcar (lambda (i) (string-to-number (match-string i value))) '(2 3 1))))
    value))

(defun mediant--task-section (entry state today deferred blocked)
  "Choose a list for ENTRY by STATE, TODAY, DEFERRED date and BLOCKED ancestry."
  (let* ((maybe (member state '("SOMEDAY/MAYBE" "SOMEDAY" "MAYBE")))
         (closed (member state '("DONE" "CANCELLED")))
         (stamps (mediant--entry-stamps entry)))
    (cond
     ((equal state "WAITING") 'waiting)
     ((or (not state) blocked (and (mediant--entry-project entry) (not maybe))) nil)
     ((and deferred (member state '("NEXT" "TODO"))) 'later)
     ((and closed stamps) nil)
     ((cl-some (lambda (stamp)
                 (when-let* ((day (mediant--stamp-first stamp)))
                   (if (eq (mediant--stamp-kind stamp) 'event)
                       (mediant--remaining-event-p stamp today)
                     (or (not maybe) (>= day today)))))
               stamps) nil)
     (maybe 'someday)
     ((equal state "DONE") 'done)
     ((equal state "CANCELLED") 'cancelled)
     ((equal state "NEXT") 'next)
     (t 'todo))))

(defun mediant--due-before-p (a b)
  "Compare two planning stamps A and B by local date and time."
  (if (= (mediant--stamp-first a) (mediant--stamp-first b))
      (< (or (mediant--stamp-time a) 0) (or (mediant--stamp-time b) 0))
    (< (mediant--stamp-first a) (mediant--stamp-first b))))

(defun mediant--project-agenda (entries today now &optional deadlines-on-days)
  "Project ENTRIES relative to absolute TODAY and local ISO minute NOW.
DEADLINES-ON-DAYS keeps deadlines in the calendar instead of the overview."
  (let ((availability (make-hash-table :test 'eq))
        (date (mediant-org-agenda--abs-to-iso today))
        (contexts (mediant--contexts entries now))
        calendar overdue deadlines next todo later waiting someday done cancelled releases)
    (dolist (entry entries)
      (let* ((context (mediant--entry-context entry contexts))
             (state (mediant--context-state context))
             (blocked (mediant--context-blocked context))
             (earliest (mediant--context-earliest context))
             (deferred (and earliest (string> earliest now) earliest)))
        ;; Preserve stored stamps for the source browser.  Project only the
        ;; outstanding plan into task classification and deadline collection.
        (setq entry (copy-mediant--entry entry))
        (setf (mediant--entry-stamps entry)
              (cl-loop for stamp in (mediant--entry-stamps entry)
                       if (eq (mediant--stamp-kind stamp) 'event) collect stamp
                       else append
                       (cl-loop for slot in (mediant--plan-slots stamp)
                                if (mediant--stamp-skipped slot)
                                do (unless (member state '("DONE" "CANCELLED")) (push slot calendar))
                                else collect slot)))
        (when (and earliest (not blocked) (not (mediant--entry-project entry))
                   (member state '("NEXT" "TODO")) (string-prefix-p date earliest))
          (push (cons earliest entry) releases))
        (pcase (mediant--task-section entry state today deferred blocked)
          ('next (push entry next))
          ('todo (push entry todo))
          ('later (push (cons deferred entry) later))
          ('waiting (push entry waiting))
          ('someday (push entry someday))
          ('done (push entry done))
          ('cancelled (push entry cancelled)))
        (dolist (stamp (mediant--entry-stamps entry))
          (let ((day (mediant--stamp-first stamp))
                (kind (mediant--stamp-kind stamp)))
            (when day
              (cond
               ((eq kind 'event) (push stamp calendar))
               ((member state '("DONE" "CANCELLED")))
               ((and (not deadlines-on-days) (eq kind 'deadline) (<= today day (+ today 30)))
                (when (and deferred (member state '("NEXT" "TODO")))
                  ;; Untimed deadlines allow the entire local day.
                  (let ((due (concat (mediant-org-agenda--abs-to-iso day) " "
                                     (or (mediant--clock-label (mediant--stamp-time stamp)) "23:59"))))
                    (puthash stamp (cons deferred (string< due deferred)) availability)))
                (push stamp deadlines))
               (t
                (when (and (< day today) (member state '("NEXT" "TODO" "WAITING")))
                  (push stamp overdue))
                (push stamp calendar))))))))
    (make-mediant--overview
     :overdue (cl-stable-sort (nreverse overdue) #'mediant--due-before-p)
     :deadlines (cl-stable-sort (nreverse deadlines) #'mediant--due-before-p)
     :calendar (nreverse calendar)
     :earliest (cl-stable-sort (nreverse releases) #'string< :key #'car)
     :contexts contexts :availability availability
     :tasks (nconc (nreverse next) (nreverse todo))
     :later (cl-stable-sort (nreverse later) #'string< :key #'car)
     :waiting (nreverse waiting) :someday (nreverse someday)
     :done (nreverse done) :cancelled (nreverse cancelled))))

(provide 'mediant-agenda)
;;; mediant-agenda.el ends here
