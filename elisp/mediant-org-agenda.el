;;; mediant-org-agenda.el --- Mediant recurrence exceptions in Org agenda -*- lexical-binding: t; -*-

;; Author: Mediant
;; Version: 0.1.0
;; Package-Requires: ((emacs "27.1") (org "9.5"))
;; Keywords: outlines, calendar

;;; Commentary:

;; This package makes Emacs Org agenda respect the Mediant recurrence
;; exception properties stored in ordinary Org property drawers:
;;
;;   :EXCEPTION-YYYY-MM-DD: cancelled
;;   :EXCEPTION-YYYY-MM-DD: shift +45m
;;   :EXCEPTION-YYYY-MM-DD: reschedule YYYY-MM-DD 18:00
;;   :EXCEPTION-NOTE-YYYY-MM-DD: Bring water
;;   :RRULE: FREQ=MONTHLY;BYDAY=-1FR
;;   :SERIES-UNTIL: YYYY-MM-DD
;;   :SHOW-YEARS: t
;;
;; Enable with:
;;
;;   (require 'mediant-org-agenda)
;;   (mediant-org-agenda-mode 1)
;;
;; Use M-x mediant-set-rrule, mediant-set-series-until,
;; mediant-set-exception, mediant-set-occurrence-note,
;; mediant-toggle-show-years or mediant-toggle-skip-missed from an Org
;; entry or agenda line.  Save the source buffer after editing.
;;
;; Task rules advance the current planning date when Org marks it DONE.
;; RRULE events join Org during timestamp collection.  Finalization reads
;; Org agenda line metadata, maps each generated recurrence occurrence back
;; to its unshifted base date, and then filters or moves the displayed line.

;;; Code:

(require 'calendar)
(require 'cl-lib)
(require 'crm)
(require 'org)
(require 'org-agenda)
(require 'org-element)
(require 'subr-x)

(defgroup mediant-org-agenda nil
  "Display Mediant recurrence exception properties in Org agenda."
  :group 'org-agenda
  :prefix "mediant-org-agenda-")

(defcustom mediant-org-agenda-enable-exceptions t
  "When non-nil, apply EXCEPTION-* properties in Org agenda."
  :type 'boolean
  :group 'mediant-org-agenda)

(defcustom mediant-org-agenda-enable-series-until t
  "When non-nil, apply SERIES-UNTIL as an exclusive recurrence end date."
  :type 'boolean
  :group 'mediant-org-agenda)

(defcustom mediant-org-agenda-show-notes t
  "When non-nil, show EXCEPTION-NOTE-* text under matching agenda items."
  :type 'boolean
  :group 'mediant-org-agenda)

(defcustom mediant-org-agenda-note-prefix "  - "
  "Prefix used for rendered Mediant exception note lines."
  :type 'string
  :group 'mediant-org-agenda)

(defcustom mediant-org-agenda-debug nil
  "When non-nil, log Mediant agenda processing decisions."
  :type 'boolean
  :group 'mediant-org-agenda)

(defcustom mediant-org-agenda-moved-prefix "  ↪ "
  "Prefix added to moved synthetic agenda lines."
  :type 'string
  :group 'mediant-org-agenda)

(defface mediant-org-agenda-note
  '((t :inherit shadow :slant italic))
  "Face used for rendered Mediant exception note lines."
  :group 'mediant-org-agenda)

(defface mediant-org-agenda-moved
  '((t :inherit default))
  "Face used for moved Mediant synthetic agenda lines."
  :group 'mediant-org-agenda)

(defun mediant-org-agenda--log (fmt &rest args)
  "Log FMT with ARGS when `mediant-org-agenda-debug' is non-nil."
  (when mediant-org-agenda-debug
    (apply #'message (concat "[mediant-org-agenda] " fmt) args)))

(defun mediant-org-agenda--valid-date-p (date)
  "Return non-nil when DATE is an ISO YYYY-MM-DD date."
  (and (stringp date)
       (string-match-p "\\`[0-9]\\{4\\}-[0-9]\\{2\\}-[0-9]\\{2\\}\\'" date)
       (condition-case nil
           (progn
             (mediant-org-agenda--iso-to-abs date)
             t)
         (error nil))))

(defun mediant-org-agenda--iso-to-abs (date)
  "Convert ISO YYYY-MM-DD DATE to an absolute calendar day."
  (unless (string-match "\\`\\([0-9]\\{4\\}\\)-\\([0-9]\\{2\\}\\)-\\([0-9]\\{2\\}\\)\\'" date)
    (error "Invalid ISO date: %S" date))
  (let* ((year (string-to-number (match-string 1 date)))
         (month (string-to-number (match-string 2 date)))
         (day (string-to-number (match-string 3 date)))
         (abs (calendar-absolute-from-gregorian (list month day year)))
         (roundtrip (calendar-gregorian-from-absolute abs)))
    (unless (and (= month (nth 0 roundtrip))
                 (= day (nth 1 roundtrip))
                 (= year (nth 2 roundtrip)))
      (error "Invalid ISO date: %S" date))
    abs))

(defun mediant-org-agenda--abs-to-iso (abs-day)
  "Convert ABS-DAY to ISO YYYY-MM-DD."
  (pcase-let ((`(,month ,day ,year) (calendar-gregorian-from-absolute abs-day)))
    (format "%04d-%02d-%02d" year month day)))

(defun mediant-org-agenda--date-prop-to-abs (date)
  "Normalize Org agenda DATE text property to an absolute day."
  (cond
   ((integerp date) date)
   ((and (listp date) (= (length date) 3))
    (calendar-absolute-from-gregorian date))
   (t nil)))

(defun mediant-org-agenda--time-to-minutes (time)
  "Return minutes after midnight for HH:MM TIME, or nil."
  (when (and (stringp time)
             (string-match "\\`\\([0-2][0-9]\\):\\([0-5][0-9]\\)\\'" time))
    (+ (* 60 (string-to-number (match-string 1 time)))
       (string-to-number (match-string 2 time)))))

(defun mediant-org-agenda--minutes-to-time (minutes)
  "Return HH:MM for MINUTES after midnight."
  (format "%02d:%02d" (/ minutes 60) (% minutes 60)))

(defun mediant-org-agenda-parse-exception-value (value)
  "Parse EXCEPTION property VALUE.
Return a plist describing the override, or nil for invalid values."
  (let ((trimmed (string-trim (or value ""))))
    (cond
     ((string= trimmed "cancelled")
      '(:kind cancelled))
     ((string-match "\\`shift \\([+-][0-9]+\\)\\([mhd]\\)\\'" trimmed)
      (let ((amount (string-to-number (match-string 1 trimmed)))
            (unit (pcase (match-string 2 trimmed)
                    ("m" 'minute)
                    ("h" 'hour)
                    ("d" 'day))))
        (unless (zerop amount) (list :kind 'shift :amount amount :unit unit))))
     ((string-match "\\`reschedule \\([0-9]\\{4\\}-[0-9]\\{2\\}-[0-9]\\{2\\}\\)\\(?: \\([0-2][0-9]:[0-5][0-9]\\)\\(?:-\\([0-2][0-9]:[0-5][0-9]\\)\\)?\\)?\\'" trimmed)
      (let ((date (match-string 1 trimmed))
            (start (match-string 2 trimmed))
            (end (match-string 3 trimmed)))
        (when (and (mediant-org-agenda--valid-date-p date)
                   (or (not start) (string< start "24:00"))
                   (or (not end) (and (string< start end) (string< end "24:00"))))
          (list :kind 'reschedule :date date :start start :end end))))
     (t nil))))

(defun mediant-org-agenda--merge-exception (exceptions date key value)
  "Set DATE KEY to VALUE in EXCEPTIONS alist and return EXCEPTIONS."
  (let ((cell (assoc date exceptions)))
    (unless cell
      (setq cell (cons date nil))
      (push cell exceptions))
    (setcdr cell (plist-put (cdr cell) key value))
    exceptions))

(defun mediant-org-agenda-read-exceptions (&optional marker pairs)
  "Read Mediant exception properties at MARKER.
Return an alist keyed by base ISO date.  Each cdr is a plist with
`:override' and/or `:note'."
  (let ((exceptions nil))
    (dolist (prop (or pairs (mediant-org-agenda--entry-property-pairs marker)))
      (let ((name (car prop))
            (value (cdr prop)))
        (cond
         ((string-match "\\`EXCEPTION-\\([0-9]\\{4\\}-[0-9]\\{2\\}-[0-9]\\{2\\}\\)\\'" name)
          (let* ((date (match-string 1 name))
                 (override (and (mediant-org-agenda--valid-date-p date)
                                (mediant-org-agenda-parse-exception-value value))))
            (when override
              (setq exceptions
                    (mediant-org-agenda--merge-exception exceptions date :override override)))))
         ((string-match "\\`EXCEPTION-NOTE-\\([0-9]\\{4\\}-[0-9]\\{2\\}-[0-9]\\{2\\}\\)\\'" name)
          (let ((date (match-string 1 name))
                (note (string-trim (or value ""))))
            (when (and (mediant-org-agenda--valid-date-p date)
                       (not (string-empty-p note)))
              (setq exceptions
                    (mediant-org-agenda--merge-exception exceptions date :note note))))))))
    exceptions))

(defun mediant-org-agenda-read-series-until (&optional marker pairs)
  "Read SERIES-UNTIL at MARKER.
Return an ISO date string or nil."
  (cdr (cl-find-if
        (lambda (prop)
          (and (string= (car prop) "SERIES-UNTIL")
               (mediant-org-agenda--valid-date-p (string-trim (cdr prop)))))
        (or pairs (mediant-org-agenda--entry-property-pairs marker)))))

(defun mediant-org-agenda--stamp-signature (stamp kind)
  "Return the property's series signature for STAMP in KIND context."
  (let* ((raw (org-element-property :raw-value stamp))
         (repeat (org-element-property :repeater-type stamp))
         (unit (org-element-property :repeater-unit stamp))
         (time (lambda (key)
                 (let ((hour (org-element-property (intern (concat ":hour-" key)) stamp))
                       (min (org-element-property (intern (concat ":minute-" key)) stamp)))
                   (and hour (format "%02d%02d" hour min)))))
         (range (and raw (string-match ">--<" raw))))
    (when (and raw (string-prefix-p "<" raw))
      (upcase
       (mapconcat
        #'identity
        (list kind (substring raw 1 11) (or (funcall time "start") "")
              (or (and (string-match-p "[0-9]:[0-9][0-9]-[0-9]" (if range (substring raw 0 range) raw))
                       (funcall time "end")) "")
              (if range (substring raw (+ range 4) (+ range 14)) "")
              (if (not repeat) "" (format "%s%s%s" (pcase repeat ('catch-up "++") ('restart ".+") (_ "+"))
                      (org-element-property :repeater-value stamp)
                      (substring (symbol-name unit) 0 1))))
        "_")))))

(defun mediant-org-agenda--stamps (tree)
  "Return timestamp and context pairs in source order for TREE."
  (let (stamps)
    (org-element-map tree '(timestamp planning)
      (lambda (el)
        (if (eq (org-element-type el) 'planning)
            (dolist (kind '(:scheduled :deadline))
              (when-let* ((stamp (org-element-property kind el)))
                (push (cons stamp (substring (symbol-name kind) 1)) stamps)))
          (unless (org-element-lineage el '(drawer property-drawer))
            (save-excursion
              (goto-char (org-element-property :begin el))
              (push (cons el (cond ((org-at-heading-p) "title")
                                   ((org-at-item-p) "item")
                                   ((org-at-table-p) "table")
                                   (t "text")))
                    stamps))))))
    (sort stamps (lambda (a b) (< (org-element-property :begin (car a))
                                  (org-element-property :begin (car b)))))))

(defun mediant-org-agenda--series (tree)
  "Return (STAMP KIND PREFIX) for each active timestamp in TREE."
  (let ((counts (make-hash-table :test 'equal)) series)
    (dolist (pair (mediant-org-agenda--stamps tree))
      (let* ((stamp (car pair))
             (sig (mediant-org-agenda--stamp-signature stamp (cdr pair))))
        (when sig
          (let ((n (1+ (gethash sig counts 0))))
            (puthash sig n counts)
            (push (list stamp (cdr pair) (format "M%d-%s-" n sig)) series)))))
    (nreverse series)))

(defun mediant-org-agenda--scope-at (tree pos)
  "Find the scoped key prefix for the active timestamp at POS in TREE."
  (cl-loop for (stamp _ prefix) in (mediant-org-agenda--series tree)
           when (= pos (org-element-property :begin stamp)) return prefix))

(defun mediant-org-agenda--drawer-pairs (tree &optional locations)
  "Collect direct section properties from TREE, including late drawers.
If LOCATIONS is a hash table, record the value bounds for source edits."
  (save-excursion
    (let (pairs)
      (org-element-map tree '(property-drawer drawer)
        (lambda (el)
          (when (and (eq 'section (org-element-type (org-element-property :parent el)))
                     (or (eq 'property-drawer (org-element-type el))
                         (equal "PROPERTIES" (upcase (org-element-property :drawer-name el)))))
            (goto-char (org-element-property :post-affiliated el))
            (forward-line)
            (while (< (point) (or (org-element-property :contents-end el) (point)))
              (when (looking-at "^[ \t]*:\\([^:\n]+\\):[ \t]*\\(.*?\\)[ \t]*$")
                (let ((key (upcase (match-string-no-properties 1))))
                  (when locations
                    (puthash key (cons (copy-marker (match-beginning 2))
                                       (copy-marker (match-end 2))) locations))
                  (push (cons key (match-string-no-properties 2)) pairs)))
              (forward-line)))))
      (nreverse pairs))))

(defun mediant-org-agenda--scoped-pairs (pairs scope)
  "Overlay SCOPE on heading-wide PAIRS without modifying the original."
  (let ((result (copy-sequence pairs)))
    (when scope
      (dolist (p pairs)
        (when (string-prefix-p scope (car p))
          (let ((key (substring (car p) (length scope))))
            (setq result (cons (cons key (cdr p)) (assoc-delete-all key result)))))))
    result))

(defun mediant-org-agenda--entry-property-pairs (&optional marker)
  "Read direct section properties at MARKER."
  (when (and marker (marker-buffer marker))
    (with-current-buffer (marker-buffer marker)
      (save-excursion
        (save-restriction
          (goto-char marker)
          (org-back-to-heading t)
          (narrow-to-region (point) (save-excursion (outline-next-heading) (point)))
          (let* ((tree (org-element-parse-buffer))
                 (pairs (mediant-org-agenda--drawer-pairs tree)))
            (if (cl-some (lambda (p) (string-match-p "\\`M[0-9]+-" (car p))) pairs)
                (mediant-org-agenda--scoped-pairs pairs (mediant-org-agenda--scope-at tree (marker-position marker)))
              pairs)))))))

(defun mediant-org-agenda--line-property (prop)
  "Return text property PROP from anywhere on the current agenda line."
  (or (get-text-property (point) prop)
      (let ((pos (line-beginning-position))
            (end (line-end-position))
            value)
        (while (and (< pos end) (not value))
          (setq value (get-text-property pos prop))
          (setq pos (next-single-property-change pos prop nil end)))
        value)))

(defun mediant-org-agenda--line-marker ()
  "Return the Org marker for the current agenda line, or nil."
  (or (mediant-org-agenda--line-property 'org-marker)
      (mediant-org-agenda--line-property 'org-hd-marker)))

(defun mediant-org-agenda--line-date ()
  "Return the agenda line absolute date at point, or nil."
  (mediant-org-agenda--date-prop-to-abs
   (or (mediant-org-agenda--line-property 'date)
       (mediant-org-agenda--line-property 'ts-date)
       (mediant-org-agenda--line-property 'day))))

(defun mediant-org-agenda--line-time-minutes ()
  "Return the agenda line time in minutes after midnight, or nil."
  (let ((tod (mediant-org-agenda--line-property 'time-of-day)))
    (when (integerp tod)
      (+ (* 60 (/ tod 100)) (% tod 100)))))

(defun mediant-org-agenda--recurring-stamp ()
  "Return the repeating timestamp of the current line, if any."
  (let ((marker (mediant-org-agenda--line-property 'org-marker)))
    (when (and marker (marker-buffer marker))
      (with-current-buffer (marker-buffer marker)
        (save-excursion
          (goto-char marker)
          (when-let* ((stamp (org-element-timestamp-parser)))
            (and (org-element-property :repeater-type stamp) stamp)))))))

(defun mediant-org-agenda--shift-target (base-abs base-min override)
  "Return target plist for shift OVERRIDE from BASE-ABS and BASE-MIN."
  (let* ((amount (plist-get override :amount))
         (unit (plist-get override :unit))
         (delta-min (pcase unit
                      ('minute amount)
                      ('hour (* amount 60))
                      ('day (* amount 1440))))
         (start-min (or base-min 0))
         (total (+ start-min delta-min))
         (day-delta (floor total 1440))
         (minute (mod total 1440)))
    (list :date-abs (+ base-abs day-delta)
          :start (and base-min (mediant-org-agenda--minutes-to-time minute)))))

(defun mediant-org-agenda--target-for-override (base-abs base-min override)
  "Return target plist for OVERRIDE from BASE-ABS and BASE-MIN."
  (pcase (plist-get override :kind)
    ('shift
     (mediant-org-agenda--shift-target base-abs base-min override))
    ('reschedule
     (let* ((date (plist-get override :date))
            (start (plist-get override :start))
            (end (plist-get override :end))
            (target (list :date-abs (mediant-org-agenda--iso-to-abs date))))
       (when (or start base-min)
         (setq target (plist-put target :start (or start (mediant-org-agenda--minutes-to-time base-min)))))
       (when end
         (setq target (plist-put target :end end)))
       target))))

(defun mediant-org-agenda--replace-first-time (line start &optional end)
  "Replace first HH:MM in LINE with START and optional END.
If LINE has no visible time, prefix a compact START marker."
  (let ((time (if end (format "%s-%s" start end) start)))
    (cond
     ((not start) line)
     ((string-match "[ 0-2][0-9]:[0-5][0-9]\\(?:-[ 0-2][0-9]:[0-5][0-9]\\)?" line)
      (replace-match time t t line))
     (t (concat time "...... " line)))))

(defun mediant-org-agenda--make-moved-line (line target note)
  "Return a moved synthetic agenda LINE for TARGET and NOTE."
  (let* ((start (plist-get target :start))
         (end (plist-get target :end))
         (text (concat mediant-org-agenda-moved-prefix
                       (mediant-org-agenda--replace-first-time
                        (substring-no-properties line) start end))))
    (add-text-properties 0 (length text)
                         `(face mediant-org-agenda-moved
                                mediant-org-agenda-synthetic t
                                mediant-source ,(mediant-org-agenda--line-marker)
                                mediant-base ,(mediant-org-agenda--abs-to-iso
                                               (mediant-org-agenda--line-date)))
                         text)
    (if (and mediant-org-agenda-show-notes note)
        (concat text "\n" (mediant-org-agenda--note-line note))
      text)))

(defun mediant-org-agenda--note-line (note)
  "Return a formatted agenda NOTE line."
  (let ((text (concat mediant-org-agenda-note-prefix note)))
    (add-text-properties 0 (length text) '(face mediant-org-agenda-note) text)
    text))

(defun mediant-org-agenda--delete-current-line ()
  "Delete current agenda line, including trailing newline if present."
  (delete-region (line-beginning-position)
                 (min (point-max) (1+ (line-end-position)))))

(defun mediant-org-agenda--insertions-by-date ()
  "Return an empty hash table keyed by absolute agenda day."
  (make-hash-table :test #'eql))

(defun mediant-org-agenda--push-insertion (table abs-day text)
  "Push TEXT into TABLE for ABS-DAY."
  (puthash abs-day (cons text (gethash abs-day table)) table))

(defun mediant-org-agenda--insert-moved-lines (table)
  "Insert moved synthetic lines from TABLE into agenda day sections."
  (maphash
   (lambda (abs-day lines)
     (let ((insert-pos nil))
       (save-excursion
         (goto-char (point-min))
         (while (and (not insert-pos) (not (eobp)))
           (if (equal (mediant-org-agenda--date-prop-to-abs
                       (get-text-property (point) 'day))
                      abs-day)
               (progn
                 (setq insert-pos (line-end-position))
                 (forward-line 1)
                 (while (and (not (eobp))
                             (not (and (mediant-org-agenda--date-prop-to-abs
                                         (get-text-property (point) 'day))
                                       (not (get-text-property (point) 'org-marker)))))
                   (setq insert-pos (line-end-position))
                   (forward-line 1)))
             (forward-line 1)))
         (when insert-pos
           (goto-char insert-pos)
           (end-of-line)
           (dolist (line (nreverse lines))
             (insert "\n" line))))))
   table))

(defun mediant-org-agenda--years-suffix (years)
  "Format YEARS for the agenda using the Emacs time locale."
  (let* ((locale (or system-time-locale
                     (getenv "LC_ALL") (getenv "LC_TIME") (getenv "LANG") "C"))
         (language (car (split-string (downcase locale) "[-_.@]")))
         (unit (pcase language
                 ((or "nb" "nn" "no") "år")
                 ("de" (if (= years 1) "Jahr" "Jahre"))
                 ("it" (if (= years 1) "anno" "anni"))
                 (_ (if (= years 1) "year" "years")))))
    (format " (%d %s)" years unit)))

(defun mediant-org-agenda--show-years (marker stamp base-key)
  "Annotate an annual event at MARKER using STAMP and its BASE-KEY."
  (when (and (eq (org-element-property :repeater-unit stamp) 'year)
             (equal (org-element-property :repeater-value stamp) 1)
             (not (mediant-org-agenda--line-property 'mediant-years))
             (with-current-buffer (marker-buffer marker)
               (save-excursion
                 (goto-char marker)
                 (org-back-to-heading t)
                 (and (not (org-get-todo-state))
                      (not (looking-at-p "^\\*+ +\\(?:NEXT\\|TODO\\|WAITING\\|MAYBE\\|SOMEDAY\\|SOMEDAY/MAYBE\\|DONE\\|CANCELLED\\) "))
                      (equal "t" (downcase (or (org-entry-get nil "SHOW-YEARS") "")))))))
    (let ((years (- (string-to-number (substring base-key 0 4))
                    (org-element-property :year-start stamp))))
      (when (> years 0)
        (save-excursion
          (end-of-line)
          (when (re-search-backward "[ \t]+:[^ \t\n]+:[ \t]*$" (line-beginning-position) t)
            (goto-char (match-beginning 0)))
          (skip-chars-backward " \t")
          (insert (propertize (mediant-org-agenda--years-suffix years) 'mediant-years t)))))))

(defconst mediant-org-agenda--weekday-codes ["SU" "MO" "TU" "WE" "TH" "FR" "SA"])

;; A rule tests a single absolute day. Interval arithmetic never traverses
;; earlier periods, including when checking a distant exception key.
(defun mediant-org-agenda--parse-rule (text)
  "Parse the supported RRULE subset in TEXT, rejecting the whole on error."
  (catch 'invalid
    (let (fields days)
      (dolist (part (split-string (upcase text) ";" nil))
        (unless (string-match "\\`\\(FREQ\\|INTERVAL\\|BYDAY\\|BYMONTHDAY\\|BYMONTH\\)=\\([^=]+\\)\\'" part)
          (throw 'invalid nil))
        (let ((key (match-string 1 part)))
          (when (assoc key fields) (throw 'invalid nil))
          (push (cons key (match-string 2 part)) fields)))
      (let* ((freq (cdr (assoc "FREQ" fields)))
             (step (or (cdr (assoc "INTERVAL" fields)) "1"))
             (numbers (lambda (key max signed)
                        (when-let* ((value (cdr (assoc key fields))))
                          (mapcar
                           (lambda (s)
                             (unless (and (string-match-p (if signed "\\`[+-]?[0-9][0-9]?\\'" "\\`[0-9][0-9]?\\'") s)
                                          (<= 1 (abs (string-to-number s)) max))
                               (throw 'invalid nil))
                             (string-to-number s))
                           (split-string value "," nil)))))
             (months (funcall numbers "BYMONTH" 12 nil))
             (dates (funcall numbers "BYMONTHDAY" 31 t)))
        (unless (and (member freq '("DAILY" "WEEKLY" "MONTHLY" "YEARLY"))
                     (string-match-p "\\`[0-9]+\\'" step)
                     (<= 1 (string-to-number step) 2147483647)
                     (not (and dates (equal freq "WEEKLY"))))
          (throw 'invalid nil))
        (when-let* ((value (cdr (assoc "BYDAY" fields))))
          (dolist (s (split-string value "," nil))
            (unless (string-match "\\`\\([+-]?[0-9][0-9]?\\)?\\(SU\\|MO\\|TU\\|WE\\|TH\\|FR\\|SA\\)\\'" s)
              (throw 'invalid nil))
            (let ((n (and (match-string 1 s) (string-to-number (match-string 1 s))))
                  (day (cl-position (match-string 2 s) mediant-org-agenda--weekday-codes :test #'equal)))
              (when (and n (or (not (<= 1 (abs n) 53)) (member freq '("DAILY" "WEEKLY"))))
                (throw 'invalid nil))
              (push (cons day n) days))))
        (list :freq freq :step (string-to-number step) :months months :dates dates :days days)))))

(defun mediant-org-agenda--periods (freq start day sm sy m y)
  "Count FREQ periods from START to DAY given their months SM, M and years SY, Y."
  (pcase freq
    ("YEARLY" (- y sy))
    ("MONTHLY" (+ (* 12 (- y sy)) (- m sm)))
    ("WEEKLY" (- (floor (1- day) 7) (floor (1- start) 7)))
    (_ (- day start))))

(defun mediant-org-agenda--rule-match (rule start day)
  "Test RULE anchored at START against DAY, both absolute calendar days."
  (pcase-let* ((`(,m ,d ,y) (calendar-gregorian-from-absolute day))
               (`(,sm ,sd ,sy) (calendar-gregorian-from-absolute start))
               (freq (plist-get rule :freq))
               (months (plist-get rule :months))
               (dates (plist-get rule :dates))
               (days (plist-get rule :days))
               (periods (mediant-org-agenda--periods freq start day sm sy m y))
               (remaining (- (calendar-last-day-of-month m y) d))
               (annual (and (equal freq "YEARLY") (not months)))
               (before (if annual (- day (calendar-absolute-from-gregorian (list 1 1 y))) (1- d)))
               (after (if annual (- (calendar-absolute-from-gregorian (list 12 31 y)) day) remaining)))
    (and (>= day start) (zerop (mod periods (plist-get rule :step)))
         (or (not months) (memq m months))
         (or (not dates) (memq d dates) (memq (- -1 remaining) dates))
         (or dates days
             (pcase freq
               ("YEARLY" (and (= d sd) (or months (= m sm))))
               ("MONTHLY" (= d sd))
               ("WEEKLY" (= (mod day 7) (mod start 7)))
               (_ t)))
         (or (not days)
             (cl-some (lambda (pair)
                        (and (= (car pair) (mod day 7))
                             (memq (cdr pair) (list nil (1+ (/ before 7)) (- -1 (/ after 7))))))
                      days)))))

(defun mediant-org-agenda--local-slot-p (day minutes)
  "Return non-nil if DAY at MINUTES exists in local time."
  (or (not minutes)
      (pcase-let* ((`(,m ,d ,y) (calendar-gregorian-from-absolute day))
                   (time (encode-time 0 (mod minutes 60) (/ minutes 60) d m y)))
        (equal (format-time-string "%H:%M" time)
               (mediant-org-agenda--minutes-to-time minutes)))))

(defun mediant-org-agenda--rule-items (stamp rule marker pairs current)
  "Produce Org items for STAMP and RULE falling on CURRENT, including moves.
MARKER and PAIRS supply the original timestamp and its scoped properties."
  (let* ((start (mediant-org-agenda--iso-to-abs (substring (org-element-property :raw-value stamp) 1 11)))
         (hour (org-element-property :hour-start stamp))
         (minutes (and hour (+ (* 60 hour) (org-element-property :minute-start stamp))))
         (duration (and minutes (string-match-p "[0-9]:[0-9][0-9]-[0-9]" (org-element-property :raw-value stamp))
                        (mod (- (+ (* 60 (org-element-property :hour-end stamp))
                                   (org-element-property :minute-end stamp)) minutes) 1440)))
         (exceptions (and mediant-org-agenda-enable-exceptions (mediant-org-agenda-read-exceptions marker pairs)))
         (until (and mediant-org-agenda-enable-series-until (mediant-org-agenda-read-series-until marker pairs)))
         (annual (and (equal (plist-get rule :freq) "YEARLY") (= (plist-get rule :step) 1)
                      (equal "t" (downcase (or (cdr (assoc "SHOW-YEARS" pairs)) "")))))
         (bases (list current)) items)
    (dolist (ex exceptions)
      (when (plist-get (cdr ex) :override)
        (cl-pushnew (mediant-org-agenda--iso-to-abs (car ex)) bases)))
    (dolist (base bases)
      (let* ((key (mediant-org-agenda--abs-to-iso base))
             (ex (cdr (assoc key exceptions)))
             (override (plist-get ex :override))
             (target (mediant-org-agenda--target-for-override base minutes override)))
        (when (and (= current (or (plist-get target :date-abs) base))
                   (not (eq (plist-get override :kind) 'cancelled))
                   (or (not until) (string< key until))
                   (mediant-org-agenda--rule-match rule start base)
                   (mediant-org-agenda--local-slot-p base minutes))
          (let* ((time (or (plist-get target :start)
                           (and minutes (mediant-org-agenda--minutes-to-time minutes))))
                 (end (or (plist-get target :end)
                          (and duration (mediant-org-agenda--minutes-to-time
                                         (mod (+ (mediant-org-agenda--time-to-minutes time) duration) 1440)))))
                 (iso (mediant-org-agenda--abs-to-iso current))
                 (ts (concat "<" iso (and time (concat " " time)) (and end (concat "-" end)) ">"))
                 (years (and annual (- (string-to-number key) (org-element-property :year-start stamp))))
                 (head (concat (org-get-heading t t nil nil) (and years (> years 0) (mediant-org-agenda--years-suffix years))))
                 (level (make-string (org-reduced-level (org-outline-level)) ?\s))
                 (item (org-agenda-format-item nil head level (org-get-category) (org-get-tags) ts org-ts-regexp)))
            (org-add-props item nil 'org-marker marker 'org-hd-marker (org-agenda-new-marker)
                           'date (calendar-gregorian-from-absolute current) 'ts-date current
                           'level level 'priority (org-get-priority item) 'type "timestamp"
                           'mediant-base key 'mediant-note (plist-get ex :note))
            (push item items)))))
    items))

(defun mediant-org-agenda--add-rules (items)
  "Replace native one-off ITEMS owned by RRULEs with this day's slots."
  ;; Org binds the agenda day dynamically during timestamp collection.
  (with-no-warnings (defvar date))
  (save-excursion
    (save-match-data
      (goto-char (point-min))
      (let ((current (calendar-absolute-from-gregorian date)) (case-fold-search t) added)
        (while (re-search-forward "^[ \t]*:\\(?:M[0-9]+-[^:\n]+-\\)?RRULE:" nil t)
          (unless (org-before-first-heading-p)
            (org-back-to-heading t)
            (unless (or (org-in-commented-heading-p) (org-in-archived-heading-p)
                        (and (org-get-todo-state)
                             (not (member (org-get-todo-state) '("NEXT" "TODO" "WAITING" "MAYBE" "SOMEDAY" "SOMEDAY/MAYBE" "DONE" "CANCELLED")))))
              (save-restriction
                (narrow-to-region (point) (save-excursion (outline-next-heading) (point)))
                (let* ((tree (org-element-parse-buffer))
                       (pairs (mediant-org-agenda--drawer-pairs tree))
                       (plan (org-element-map tree 'planning #'identity nil t))
                       (planned (or (org-element-property :scheduled plan)
                                    (org-element-property :deadline plan)))
                       (stamps (org-element-map tree 'timestamp
                                 (lambda (s)
                                   (and (memq (org-element-property :type s) '(active active-range))
                                        (not (org-element-lineage s '(drawer property-drawer planning))) s)))))
                  (dolist (stamp stamps)
                    (let* ((raw (org-element-property :raw-value stamp))
                           (pos (org-element-property :begin stamp))
                           (scope (mediant-org-agenda--scope-at tree pos))
                           (key (concat scope "RRULE"))
                           (name (cond ((assoc key pairs) key) ((and (not planned) (= 1 (length stamps))) "RRULE")))
                           (value (cdr (assoc name pairs)))
                           (rule (and value (mediant-org-agenda--parse-rule value))))
                      (when (and rule (= 1 (cl-count name pairs :key #'car :test #'equal))
                                 (not (org-element-property :repeater-type stamp))
                                 (not (string-match-p ">--<" raw))
                                 (mediant-org-agenda--valid-date-p (substring raw 1 11)))
                        (setq items (cl-remove-if
                                     (lambda (item)
                                       (let ((marker (get-text-property 0 'org-marker item)))
                                         (and marker (= pos (marker-position marker))))) items))
                        (setq added (nconc (mediant-org-agenda--rule-items
                                            stamp rule (org-agenda-new-marker pos)
                                            (mediant-org-agenda--scoped-pairs pairs scope) current) added))))))))
            (outline-next-heading)))
        (append items added)))))

(defun mediant-org-agenda--process-line (insertions)
  "Process current agenda line and add moved lines to INSERTIONS."
  (unless (get-text-property (point) 'mediant-org-agenda-synthetic)
    (let* ((marker (mediant-org-agenda--line-marker))
           (base-abs (mediant-org-agenda--line-date))
           (recurring (mediant-org-agenda--recurring-stamp)))
      (when-let* ((note (and mediant-org-agenda-show-notes (mediant-org-agenda--line-property 'mediant-note))))
        (end-of-line)
        (insert "\n" (mediant-org-agenda--note-line note))
        (forward-line 1))
      (when (and marker base-abs recurring)
        (let* ((base-key (mediant-org-agenda--abs-to-iso base-abs))
               (exceptions (and mediant-org-agenda-enable-exceptions
                                (mediant-org-agenda-read-exceptions marker)))
               (series-until (and mediant-org-agenda-enable-series-until
                                  (mediant-org-agenda-read-series-until marker)))
               (exception (cdr (assoc base-key exceptions)))
               (override (plist-get exception :override))
               (note (plist-get exception :note))
               (delete-line nil))
          (mediant-org-agenda--show-years marker recurring base-key)
          (when (and series-until
                     (>= base-abs (mediant-org-agenda--iso-to-abs series-until)))
            (setq delete-line t)
            (mediant-org-agenda--log "suppress %s at/after SERIES-UNTIL %s" base-key series-until))
          (when (and override (eq (plist-get override :kind) 'cancelled))
            (setq delete-line t)
            (mediant-org-agenda--log "suppress cancelled occurrence %s" base-key))
          (when (and override (memq (plist-get override :kind) '(shift reschedule))
                     (not delete-line))
            (let* ((line (buffer-substring (line-beginning-position) (line-end-position)))
                   (target (mediant-org-agenda--target-for-override
                            base-abs (mediant-org-agenda--line-time-minutes) override)))
              (mediant-org-agenda--push-insertion
               insertions
               (plist-get target :date-abs)
               (mediant-org-agenda--make-moved-line line target note))
              (setq delete-line t)
              (mediant-org-agenda--log "move occurrence %s to %s"
                                       base-key
                                       (mediant-org-agenda--abs-to-iso (plist-get target :date-abs)))))
          (cond
           (delete-line
            (mediant-org-agenda--delete-current-line)
            'deleted)
           ((and mediant-org-agenda-show-notes note)
            (end-of-line)
            (insert "\n" (mediant-org-agenda--note-line note))
            (forward-line 1)
            'kept)
           (t 'kept)))))))

(defun mediant-org-agenda--grid-line-p ()
  "Return non-nil if the current line is an Org agenda time-grid line.
Grid lines carry `time-of-day' but no `org-marker'.  Text properties may
sit past the category prefix, so we scan the full line width."
  (and (mediant-org-agenda--line-property 'time-of-day)
       (not (mediant-org-agenda--line-property 'org-marker))
       (not (mediant-org-agenda--line-property 'org-hd-marker))
       (not (get-text-property (line-beginning-position) 'org-agenda-date-header))
       (not (get-text-property (line-beginning-position) 'mediant-org-agenda-synthetic))))

(defun mediant-org-agenda--clean-orphan-grid ()
  "Remove time-grid lines from day sections with no remaining timed entries.
`org-agenda-add-time-grid-maybe' runs before the finalize hook, so grid lines
for a day whose only timed entry was suppressed must be cleaned up manually."
  (let (delete-regions)
    (save-excursion
      (goto-char (point-min))
      (while (not (eobp))
        (when (get-text-property (line-beginning-position) 'org-agenda-date-header)
          (let ((section-end (save-excursion
                               (forward-line 1)
                               (while (and (not (eobp))
                                          (not (get-text-property
                                                (line-beginning-position)
                                                'org-agenda-date-header)))
                                 (forward-line 1))
                               (point)))
                (has-timed nil)
                (grid-regions nil))
            (save-excursion
              (forward-line 1)
              (while (< (point) section-end)
                (cond
                 ((mediant-org-agenda--grid-line-p)
                  (push (cons (line-beginning-position)
                              (min (point-max) (1+ (line-end-position))))
                        grid-regions))
                 ((or (and (mediant-org-agenda--line-property 'time-of-day)
                           (mediant-org-agenda--line-property 'org-marker))
                      (get-text-property (line-beginning-position)
                                         'mediant-org-agenda-synthetic))
                  (setq has-timed t)))
                (forward-line 1)))
            (mediant-org-agenda--log
             "clean-orphan-grid: day section has-timed=%s grid-lines=%d"
             has-timed (length grid-regions))
            (unless has-timed
              (setq delete-regions (nconc delete-regions grid-regions)))))
        (forward-line 1)))
    (dolist (r (sort delete-regions (lambda (a b) (> (car a) (car b)))))
      (delete-region (car r) (cdr r)))))

(defun mediant-org-agenda--remove-empty-day-headers ()
  "Remove day header lines whose sections have no remaining event lines.
Only called when `org-agenda-show-all-dates' is nil."
  (save-excursion
    (goto-char (point-min))
    (while (not (eobp))
      (let ((bol (line-beginning-position)))
        (if (get-text-property bol 'org-agenda-date-header)
            (let ((header-start (line-beginning-position))
                  (header-end (min (point-max) (1+ (line-end-position))))
                  (has-events nil))
              (save-excursion
                (forward-line 1)
                (while (and (not (eobp)) (not has-events))
                  (let ((pos (line-beginning-position)))
                    (cond
                     ((get-text-property pos 'org-agenda-date-header)
                      (goto-char (point-max)))
                     ((and (get-text-property pos 'org-marker)
                           (eq (get-text-property pos 'org-agenda-type) 'agenda))
                      (setq has-events t))
                     ((get-text-property pos 'mediant-org-agenda-synthetic)
                      (setq has-events t))
                     (t (forward-line 1))))))
              (if has-events
                  (forward-line 1)
                (delete-region header-start header-end)))
          (forward-line 1))))))

(defun mediant-org-agenda-apply ()
  "Apply Mediant recurrence exceptions to the current Org agenda buffer."
  (when (derived-mode-p 'org-agenda-mode)
    (let ((insertions (mediant-org-agenda--insertions-by-date)))
      (save-excursion
        (goto-char (point-min))
        (while (not (eobp))
          (let ((result (mediant-org-agenda--process-line insertions)))
            (unless (eq result 'deleted)
              (forward-line 1)))))
      (mediant-org-agenda--insert-moved-lines insertions)
      (mediant-org-agenda--clean-orphan-grid)
      (unless org-agenda-show-all-dates
        (mediant-org-agenda--remove-empty-day-headers)))))

(defvar org-last-state)

(defun mediant-org-agenda--align-period (rule start day)
  "Skip inactive periods of RULE from DAY using START as the anchor."
  (pcase-let* ((`(,m ,_ ,y) (calendar-gregorian-from-absolute day))
               (`(,sm ,_ ,sy) (calendar-gregorian-from-absolute start))
               (freq (plist-get rule :freq))
               (jump (mod (- (mediant-org-agenda--periods freq start day sm sy m y))
                          (plist-get rule :step))))
    (if (zerop jump) day
      (pcase freq
        ("YEARLY" (calendar-absolute-from-gregorian (list 1 1 (+ y jump))))
        ("MONTHLY" (let ((month (+ (1- m) jump)))
                     (calendar-absolute-from-gregorian
                      (list (1+ (mod month 12)) 1 (+ y (/ month 12))))))
        ("WEEKLY" (+ day (* 7 jump) (- (mod (1- day) 7))))
        (_ (+ day jump))))))

(defun mediant-org-agenda--next-task-day (rule stamp skip until after exceptions)
  "Find a RULE match for STAMP beyond AFTER, respecting SKIP, UNTIL and EXCEPTIONS."
  (let* ((start (mediant-org-agenda--iso-to-abs (substring (org-element-property :raw-value stamp) 1 11)))
         (hour (org-element-property :hour-start stamp))
         (minutes (and hour (+ (* hour 60) (org-element-property :minute-start stamp))))
         (limit (and until (mediant-org-agenda--iso-to-abs until))))
    (mediant-org-agenda--next-rule-day rule start minutes after limit skip exceptions)))

(defun mediant-org-agenda--next-rule-day (rule start minutes after limit &optional skip exceptions)
  "Find RULE's next day after AFTER, anchored at START and MINUTES.
LIMIT is exclusive.  SKIP ignores missed dates and EXCEPTIONS can cancel slots."
  (let* ((today (calendar-absolute-from-gregorian (calendar-current-date)))
         (now (decode-time))
         (day (max (1+ after)
                   (if (not skip) start
                     (if (> (or minutes 0) (+ (* 60 (nth 2 now)) (nth 1 now))) today (1+ today)))))
         (limit (min (calendar-absolute-from-gregorian '(12 31 9999))
                     (+ day (* 146097 (plist-get rule :step)))
                     (if limit (1- limit) most-positive-fixnum))))
    (while (and (<= day limit)
                (or (= 1 (plist-get rule :step))
                    (<= (setq day (mediant-org-agenda--align-period rule start day)) limit))
                (not (and (mediant-org-agenda--rule-match rule start day)
                          (mediant-org-agenda--local-slot-p day minutes)
                          (not (eq (plist-get (plist-get (cdr (assoc (mediant-org-agenda--abs-to-iso day)
                                                                    exceptions)) :override) :kind)
                                   'cancelled)))))
      (setq day (1+ day)))
    (and (<= day limit) day)))

(defun mediant-org-agenda--task-plan ()
  "Resolve a rule and its first outstanding slot in the narrowed heading."
  (let* ((tree (org-element-parse-buffer))
         (pairs (mediant-org-agenda--drawer-pairs tree))
         (rule (and (= 1 (cl-count "RRULE" pairs :key #'car :test #'equal))
                    (mediant-org-agenda--parse-rule (cdr (assoc "RRULE" pairs)))))
         (planning (org-element-map tree 'planning #'identity nil t))
         (scheduled (org-element-property :scheduled planning))
         (deadline (org-element-property :deadline planning))
         (stamp (or scheduled deadline))
         (raw (org-element-property :raw-value stamp)))
    (when (and rule raw (not (and scheduled deadline))
               (string-prefix-p "<" raw) (not (string-match-p ">--<" raw))
               (mediant-org-agenda--valid-date-p (substring raw 1 11))
               (not (org-element-property :repeater-type stamp)))
      (let* ((scope (mediant-org-agenda--scope-at tree (org-element-property :begin stamp)))
             (pairs (mediant-org-agenda--scoped-pairs pairs scope))
             (until (and mediant-org-agenda-enable-series-until
                         (mediant-org-agenda-read-series-until nil pairs)))
             (exceptions (and mediant-org-agenda-enable-exceptions
                              (mediant-org-agenda-read-exceptions nil pairs)))
             (base (mediant-org-agenda--iso-to-abs (substring raw 1 11)))
             (ex (cdr (assoc (substring raw 1 11) exceptions))))
        (when (eq (plist-get (plist-get ex :override) :kind) 'cancelled)
          (setq base (mediant-org-agenda--next-task-day rule stamp nil until base exceptions)
                ex (and base (cdr (assoc (mediant-org-agenda--abs-to-iso base) exceptions)))))
        (list :stamp stamp :scope scope :kind (if scheduled 'scheduled 'deadline)
              :rule rule :until until :exceptions exceptions :base base :exception ex
              :skip (equal (downcase (or (cdr (assoc "RRULE-MODE" pairs)) "")) "skip"))))))

(defun mediant-org-agenda--task-display-stamp (plan)
  "Render PLAN's effective timestamp, retaining duration and warning offsets."
  (let* ((stamp (plist-get plan :stamp))
         (raw (org-element-property :raw-value stamp))
         (hour (org-element-property :hour-start stamp))
         (minutes (and hour (+ (* hour 60) (org-element-property :minute-start stamp))))
         (base (plist-get plan :base))
         (target (mediant-org-agenda--target-for-override
                  base minutes (plist-get (plist-get plan :exception) :override)))
         (day (or (plist-get target :date-abs) base))
         (start (plist-get target :start))
         (duration (and minutes (string-match-p "[0-9]:[0-9][0-9]-[0-9]" raw)
                        (mod (- (+ (* 60 (org-element-property :hour-end stamp))
                                   (org-element-property :minute-end stamp)) minutes) 1440)))
         (end (or (plist-get target :end)
                  (and duration start
                       (mediant-org-agenda--minutes-to-time
                        (mod (+ (mediant-org-agenda--time-to-minutes start) duration) 1440)))))
         (warning (and (string-match "[ \t]+--?[0-9]+[hdwmy]" raw) (match-string 0 raw))))
    (concat "<" (mediant-org-agenda--abs-to-iso day)
            (cond (start (concat " " start (and end (concat "-" end))))
                  (minutes (substring raw (string-match "[ \t]+[0-9]+:" raw)
                                      (or (string-match "[ \t]+-" raw) -1))))
            warning ">")))

(defun mediant-org-agenda--project-task (plan collect args)
  "Run Org's planning COLLECT with ARGS on a copy of PLAN's heading.
Keep native warning and overdue calculations and point back to the source."
  (let* ((stamp (plist-get plan :stamp))
         (pos (org-element-property :begin stamp))
         (head (org-agenda-new-marker (point-min)))
         (marker (org-agenda-new-marker pos))
         (base (mediant-org-agenda--abs-to-iso (plist-get plan :base)))
         (text (concat (buffer-substring-no-properties (point-min) pos)
                       (mediant-org-agenda--task-display-stamp plan)
                       (buffer-substring-no-properties
                        (+ pos (length (org-element-property :raw-value stamp))) (point-max))))
         (file buffer-file-name)
         (category (org-get-category))
         (tags (save-restriction (widen) (org-get-tags)))
         (keywords (list (append '(sequence) org-not-done-keywords '("|") org-done-keywords))))
    (with-temp-buffer
      (insert text)
      (let ((org-todo-keywords keywords)) (delay-mode-hooks (org-mode)))
      ;; Org abbreviates buffer-file-name for agenda tooltips.  A modified
      ;; copy visiting FILE would let save-some-buffers overwrite the entire
      ;; source with this one heading during collection.
      (set-buffer-modified-p nil)
      (setq-local buffer-read-only t)
      (setq-local auto-save-visited-mode nil)
      (setq-local org-category category)
      (setq-local org-file-tags tags)
      (goto-char (point-min))
      (let ((items (let ((buffer-file-name file)) (apply collect args))))
        (dolist (item items)
          (org-add-props item nil 'org-marker marker 'org-hd-marker head
                         'mediant-base base 'mediant-note (plist-get (plist-get plan :exception) :note)))
        items))))

(defun mediant-org-agenda--planning-items (kind collect &rest args)
  "Replace only KIND items with active task exceptions from COLLECT and ARGS."
  (let ((items (apply collect args)))
    (when mediant-org-agenda-enable-exceptions
      (save-excursion
        (goto-char (point-min))
        (let ((case-fold-search t))
          (while (re-search-forward "^[ \t]*:\\(?:M[0-9]+-[^:\n]+-\\)?EXCEPTION-\\(?:NOTE-\\)?[0-9-]+:" nil t)
            (unless (org-before-first-heading-p)
              (org-back-to-heading t)
              (when (and (looking-at-p "^\\*+[ \t]+\\(?:NEXT\\|TODO\\|WAITING\\|MAYBE\\|SOMEDAY\\|SOMEDAY/MAYBE\\|DONE\\|CANCELLED\\)[ \t]")
                         (not (org-in-commented-heading-p)) (not (org-in-archived-heading-p)))
                (save-restriction
                  (narrow-to-region (point) (save-excursion (outline-next-heading) (point)))
                  (when-let* ((plan (mediant-org-agenda--task-plan))
                              ((eq kind (plist-get plan :kind)))
                              (raw (org-element-property :raw-value (plist-get plan :stamp)))
                              ((assoc (substring raw 1 11) (plist-get plan :exceptions))))
                    (setq items
                          (cl-remove-if
                           (lambda (item)
                             (let ((m (get-text-property 0 'org-hd-marker item)))
                               (and m (= (marker-position m) (point-min))))) items))
                    (when (plist-get plan :base)
                      (setq items (nconc items (mediant-org-agenda--project-task plan collect args)))))))
              (outline-next-heading))))))
    items))

(defun mediant-org-agenda--scheduled (fn &rest args)
  "Collect scheduled items with task exceptions using FN and ARGS."
  (apply #'mediant-org-agenda--planning-items 'scheduled fn args))

(defun mediant-org-agenda--deadlines (fn &rest args)
  "Collect deadlines with task exceptions using FN and ARGS."
  (apply #'mediant-org-agenda--planning-items 'deadline fn args))

(defun mediant-org-agenda--reset-checklist ()
  "Clear list checkboxes in the current section, excluding child headings."
  (save-excursion
    (save-restriction
      (org-back-to-heading t)
      (narrow-to-region (point) (save-excursion (outline-next-heading) (point)))
      (let (boxes)
        (org-element-map (org-element-parse-buffer) 'item
          (lambda (item)
            (unless (org-element-lineage item '(drawer property-drawer))
              (goto-char (org-element-property :begin item))
              ;; Org parses lowercase x as text in some versions.
              (when (let ((case-fold-search t))
                      (and (looking-at org-list-full-item-re) (match-beginning 3)))
                (setq boxes t)
                (unless (equal (match-string 3) "[ ]")
                  (replace-match "[ ]" t t nil 3))))))
        (when boxes
          (goto-char (point-min))
          (org-update-checkbox-count 'narrow))))))

(defun mediant-org-agenda--plan-dates ()
  "Return the current heading's stored planning dates."
  (list (org-entry-get nil "SCHEDULED") (org-entry-get nil "DEADLINE")))

(defun mediant-org-agenda--repeat-plans (repeat done)
  "Limit Org's REPEAT operation to planning timestamps when marking DONE."
  (cond
   ((not (member org-last-state '("TODO" "NEXT" "WAITING" "MAYBE" "SOMEDAY" "SOMEDAY/MAYBE")))
    (funcall repeat done))
   ((equal done "CANCELLED") nil)
   ((not (equal done "DONE")) (funcall repeat done))
   (t
    ;; Org scans every active timestamp twice, first to decide whether to
    ;; reopen the task and then to advance it.  Protect calendar events in
    ;; both passes, and keep a fixed schedule alongside a repeating deadline.
    (let ((before (mediant-org-agenda--plan-dates))
          (timestamp (symbol-function 'org-at-timestamp-p))
          (remove-keyword (symbol-function 'org-remove-timestamp-with-keyword))
          (org-todo-repeat-to-state t))
      (cl-letf (((symbol-function 'org-at-timestamp-p)
                 (lambda (&optional type)
                   (and (or (not (eq type 'agenda)) (save-match-data (org-at-planning-p)))
                        (funcall timestamp type))))
                ((symbol-function 'org-remove-timestamp-with-keyword)
                 (lambda (keyword &rest args)
                   (unless (equal keyword org-scheduled-string)
                     (apply remove-keyword keyword args)))))
        (atomic-change-group
          (prog1 (funcall repeat done)
            (when (and (member (org-get-todo-state) '("TODO" "NEXT" "WAITING" "MAYBE" "SOMEDAY" "SOMEDAY/MAYBE"))
                       (not (equal before (mediant-org-agenda--plan-dates))))
              (mediant-org-agenda--reset-checklist)))))))))

(defun mediant-org-agenda--advance-task (done)
  "Advance a single planning date when Org changes an active task to DONE."
  (when (and (equal done "DONE") (member org-last-state '("TODO" "NEXT" "WAITING" "MAYBE" "SOMEDAY" "SOMEDAY/MAYBE"))
             (save-excursion
               (org-back-to-heading t)
               (re-search-forward "^[ \t]*:RRULE:" (save-excursion (outline-next-heading) (point)) t)))
    (save-excursion
      (org-back-to-heading t)
      (save-restriction
        (narrow-to-region (point) (save-excursion (outline-next-heading) (point)))
        (when-let* ((plan (mediant-org-agenda--task-plan))
                    (stamp (plist-get plan :stamp))
                    (base (plist-get plan :base))
                    (next (mediant-org-agenda--next-task-day
                           (plist-get plan :rule) stamp (plist-get plan :skip)
                           (plist-get plan :until) base (plist-get plan :exceptions))))
          (atomic-change-group
            (goto-char (1+ (org-element-property :begin stamp)))
            (delete-char 10)
            (insert (mediant-org-agenda--abs-to-iso next))
            (when (looking-at "[ \t]+\\([[:alpha:].]+\\)")
              (replace-match (calendar-day-name (calendar-gregorian-from-absolute next) t) t t nil 1))
            ;; A scoped planning key includes the stored base date.
            (when-let* ((scope (plist-get plan :scope))
                        (new-scope (replace-regexp-in-string
                                    (regexp-quote (substring (org-element-property :raw-value stamp) 1 11))
                                    (mediant-org-agenda--abs-to-iso next) scope)))
              (let ((locations (make-hash-table :test 'equal)))
                (mediant-org-agenda--drawer-pairs (org-element-parse-buffer) locations)
                (maphash
                 (lambda (key markers)
                   (when (string-prefix-p scope key)
                     (save-excursion
                       (goto-char (car markers))
                       (beginning-of-line)
                       (when (looking-at (concat "[ \t]*:\\(" (regexp-quote scope) "\\)"))
                         (replace-match new-scope t t nil 1)))))
                 locations)))
            (org-back-to-heading t)
            (let ((org-log-done nil) (org-todo-log-states nil))
              (org-todo org-last-state)
              (org-add-planning-info nil nil 'closed))
            (mediant-org-agenda--reset-checklist)))))))

;;; Editing Mediant properties

(defun mediant-org-agenda--property-key (name tree pairs pos value)
  "Resolve NAME at POS in TREE using PAIRS, checking ownership for VALUE."
  (let* ((rule (equal name "RRULE"))
         (series (mediant-org-agenda--series tree))
         (plans (cl-remove-if-not
                 (lambda (item) (member (nth 1 item) '("scheduled" "deadline"))) series))
         (pointed (cl-find-if
                   (lambda (item)
                     (let* ((stamp (car item))
                            (begin (org-element-property :begin stamp)))
                       (and (<= begin pos)
                            (< pos (+ begin (length (org-element-property :raw-value stamp)))))))
                   series))
         ;; From the heading, a bare rule belongs to planning.  At the
         ;; event timestamp, read or write only its own scoped rule.
         (task (and plans (or (not pointed) (memq pointed plans))))
         (eligible
          (if rule
              (if task plans (cl-set-difference series plans))
            (cl-remove-if-not
             (lambda (item)
               (or (org-element-property :repeater-type (car item))
                   (assoc (concat (nth 2 item) "RRULE") pairs)
                   (and (memq item plans) (assoc "RRULE" pairs))))
             series)))
         (selected (if (cdr eligible) (and (memq pointed eligible) pointed) (car eligible)))
         (scope (nth 2 selected)))
    (cond
     ((and value (equal name "RRULE-MODE")
           (not (and task (assoc "RRULE" pairs))))
      (user-error "Set a task recurrence rule first"))
     ((member name '("SHOW-YEARS" "RRULE-MODE")) name)
     ((and value rule task (not (= 1 (length eligible))))
      (user-error "A task rule needs one scheduled date or one deadline"))
     ((and value rule (not eligible))
      (user-error "A recurrence rule needs an active timestamp"))
     ((and rule task (not value)) name)
     ((and (cdr eligible) (not scope))
      (user-error "Place point on the timestamp to edit"))
     ((and rule value
           (or (org-element-property :repeater-type (car selected))
               (string-match-p ">--<" (org-element-property :raw-value (car selected)))))
      (user-error "Choose a single date without an inline repeater"))
     ((and rule task) name)
     ((and scope (or (cdr eligible) (and rule plans)
                     (if rule (assoc (concat scope name) pairs)
                       (cl-some (lambda (p) (string-prefix-p scope (car p))) pairs))))
      (concat scope name))
     (t name))))

(defun mediant-org-agenda--check-property (name value)
  "Reject unsupported Mediant property NAME or VALUE before editing."
  (unless
      (pcase name
        ("RRULE" (or (null value) (mediant-org-agenda--parse-rule value)))
        ("RRULE-MODE" (member value '(nil "skip")))
        ("SERIES-UNTIL" (or (null value) (mediant-org-agenda--valid-date-p value)))
        ("SHOW-YEARS" (member value '(nil "t")))
        ((pred (lambda (key) (string-prefix-p "EXCEPTION-" key)))
         (let* ((note (string-prefix-p "EXCEPTION-NOTE-" name))
                (date (substring name (if note 15 10))))
           (and (mediant-org-agenda--valid-date-p date)
                (or note (null value) (mediant-org-agenda-parse-exception-value value))))))
    (user-error "Invalid Mediant property %s or value %S" name value)))

(defun mediant-org-agenda--write-property (key text pairs locations)
  "Write TEXT or remove KEY using drawer PAIRS and source LOCATIONS."
  (when (> (cl-count key pairs :key #'car :test #'equal) 1)
    (user-error "Resolve duplicate %s properties first" key))
  (let ((local (assoc key pairs)))
    (unless (equal text (cdr local))
      (cond
       ;; Org's property API cannot address late legacy drawers.
       ((and local (not (org-entry-get nil key)))
        (save-excursion
          (let ((bounds (gethash key locations)))
            (goto-char (car bounds))
            (if text
                (progn
                  (delete-region (point) (cdr bounds))
                  (when (eq (char-before) ?:) (insert " "))
                  (insert text))
              (delete-region (line-beginning-position) (line-beginning-position 2))))))
       (text (org-entry-put nil key text))
       (local (org-entry-delete nil key))))))

(defun mediant-org-agenda--inline-base (stamp pairs)
  "Find the first unskipped base date of inline STAMP using scoped PAIRS."
  (let* ((exceptions (mediant-org-agenda-read-exceptions nil pairs))
         (until (mediant-org-agenda-read-series-until nil pairs))
         (unit (org-element-property :repeater-unit stamp))
         (step (org-element-property :repeater-value stamp))
         (raw (org-element-property :raw-value stamp))
         (date (substring raw 1 11)))
    (when (and (> step 0) (memq unit '(day week month year)))
      (when (eq unit 'week) (setq step (* step 7) unit 'day))
      ;; Step only through consecutive cancellations, using Org's date math.
      (with-temp-buffer
        (insert (substring raw 0 11) ">")
        (while (and date (or (null until) (string< date until))
                    (eq (plist-get (plist-get (cdr (assoc date exceptions)) :override) :kind)
                        'cancelled))
          (goto-char 2)
          (org-timestamp-change step unit)
          (let ((next (buffer-substring-no-properties 2 12)))
            (setq date (and (string< date next) next)))))
      (and date (or (null until) (string< date until)) date))))

(defun mediant-org-agenda--skips-current-plan-p (tree pairs key name)
  "Whether cancelling KEY for NAME in TREE with PAIRS skips the active plan."
  (and (member (org-get-todo-state) '("TODO" "NEXT" "WAITING" "MAYBE" "SOMEDAY" "SOMEDAY/MAYBE"))
       (cl-loop for (stamp kind scope) in (mediant-org-agenda--series tree)
                thereis
                (and (member kind '("scheduled" "deadline"))
                     (or (equal key name) (equal key (concat scope name)))
                     (equal (substring name (length "EXCEPTION-"))
                            (if (org-element-property :repeater-type stamp)
                                (mediant-org-agenda--inline-base
                                 stamp (mediant-org-agenda--scoped-pairs pairs scope))
                              (when-let* ((plan (mediant-org-agenda--task-plan))
                                          (base (plist-get plan :base)))
                                (mediant-org-agenda--abs-to-iso base))))))))

(defun mediant-org-agenda--property (name marker write value)
  "Read NAME at MARKER, or WRITE VALUE to the resolved local property."
  (mediant-org-agenda--check-property name value)
  (let ((target (or marker (and (derived-mode-p 'org-agenda-mode)
                                (or (mediant-org-agenda--line-property 'mediant-source)
                                    (mediant-org-agenda--line-marker)))
                    (point-marker))))
    (unless (marker-buffer target) (user-error "No live Org entry"))
    (with-current-buffer (marker-buffer target)
      (unless (derived-mode-p 'org-mode) (user-error "Select an Org entry"))
      (save-excursion
        (save-restriction
          (widen)
          (goto-char target)
          (org-back-to-heading t)
          (narrow-to-region (point) (save-excursion (outline-next-heading) (point)))
          (let* ((tree (org-element-parse-buffer))
                 (locations (and write (make-hash-table :test 'equal)))
                 (pairs (mediant-org-agenda--drawer-pairs tree locations))
                 (key (mediant-org-agenda--property-key name tree pairs (marker-position target) value))
                 (local (assoc key pairs))
                 (fallback (and (not (equal name "RRULE")) (not (equal key name))
                                (cdr (assoc name pairs)))))
            (if (not write)
                (let ((text (if local (cdr local) fallback)))
                  (unless (equal text "") text))
              (atomic-change-group
                (when (and (equal key "RRULE") local (null value)
                           (equal (downcase (or (cdr (assoc "RRULE-MODE" pairs)) "")) "skip"))
                  (mediant-org-agenda--write-property "RRULE-MODE" nil pairs locations))
                (let ((reset (and (equal value "cancelled")
                                  (string-prefix-p "EXCEPTION-" name)
                                  (mediant-org-agenda--skips-current-plan-p tree pairs key name))))
                  (mediant-org-agenda--write-property key (or value (and fallback "")) pairs locations)
                  (when reset (mediant-org-agenda--reset-checklist))))
              value)))))))

(defun mediant-property-get (name &optional marker)
  "Read the effective Mediant property NAME at MARKER or point.
Use an unprefixed name such as RRULE or EXCEPTION-NOTE-2027-01-29.
On a heading with several series, select a timestamp."
  (mediant-org-agenda--property (upcase name) marker nil nil))

(defun mediant-property-set (name value &optional marker)
  "Set Mediant property NAME to VALUE at MARKER or point.
Nil or empty VALUE clears the setting for the selected series only.
Return the stored value or nil.  Leave saving the source to the caller."
  (when (and value (string-match-p "[\r\n]" value))
    (user-error "Use a single line for a Mediant property"))
  (mediant-org-agenda--property (upcase name) marker t
                                (unless (or (null value) (string-blank-p value)) (string-trim value))))

(defconst mediant-org-agenda--positions
  '(("First" . 1) ("Second" . 2) ("Third" . 3) ("Fourth" . 4)
    ("Fifth" . 5) ("Second to last" . -2) ("Last" . -1)))

(defun mediant-org-agenda--read-selections (prompt choices defaults)
  "Read one or more labels from CHOICES with PROMPT and DEFAULTS.
Return the corresponding rule components separated by commas."
  (let ((completion-ignore-case t)
        (crm-separator "[ \t]*,[ \t]*")
        (initial (and defaults
                      (mapconcat (lambda (v) (car (rassoc v choices))) defaults ",")))
        (question prompt) selected)
    (while (not selected)
      (setq selected (mapcar (lambda (s) (cdr (assoc-string s choices t)))
                             (completing-read-multiple question choices nil t initial)))
      (when (or (null selected) (memq nil selected))
        (setq selected nil initial nil question (concat "Choose from the list. " prompt))))
    (mapconcat (lambda (v) (format "%s" v)) (delete-dups selected) ",")))

(defun mediant-org-agenda--read-pattern (frequency rule)
  "Read day choices for FREQUENCY, using parsed RULE as defaults."
  (let* ((days (plist-get rule :days))
         (dates (plist-get rule :dates))
         (week (mapcar (lambda (n) (cons (calendar-day-name n nil t)
                                         (aref mediant-org-agenda--weekday-codes n)))
                       '(1 2 3 4 5 6 0)))
         (completion-ignore-case t))
    (pcase frequency
      ("Weekly on selected days"
       (concat ";BYDAY="
               (mediant-org-agenda--read-selections
                "Weekdays (comma-separated, TAB for names): " week
                (mapcar (lambda (day) (aref mediant-org-agenda--weekday-codes (car day)))
                        (reverse days)))))
      ("Monthly on selected dates"
       (let ((choices (append (mapcar (lambda (n) (cons (number-to-string n) n))
                                      (number-sequence 1 31))
                              '(("Last" . -1)))))
         (concat ";BYMONTHDAY="
                 (mediant-org-agenda--read-selections
                  "Dates (1–31 or Last, comma-separated): " choices dates))))
      ("Monthly by weekday"
       (let* ((position (completing-read "Which occurrence (First, Second, …, Last)? "
                                         mediant-org-agenda--positions nil t nil nil
                                         (or (car (rassoc (cdar days) mediant-org-agenda--positions)) "First")))
              (weekday (completing-read "Weekday (TAB for names): " week nil t nil nil
                                        (calendar-day-name (or (caar days) 1) nil t))))
         (concat ";BYDAY=" (number-to-string (cdr (assoc-string position mediant-org-agenda--positions t)))
                 (cdr (assoc-string weekday week t)))))
      (_ ""))))

(defun mediant-org-agenda--rule-choice (rule)
  "Return the exact guided choice for RULE, or nil for a custom rule."
  (let ((freq (plist-get rule :freq))
        (days (plist-get rule :days))
        (dates (plist-get rule :dates)))
    (unless (plist-get rule :months)
      (cond
       ((not (or days dates)) (capitalize freq))
       ((equal freq "WEEKLY") "Weekly on selected days")
       ((and (equal freq "MONTHLY") (not days) (cl-every (lambda (n) (>= n -1)) dates))
        "Monthly on selected dates")
       ((and (equal freq "MONTHLY") (not dates) (= (length days) 1)
             (rassoc (cdar days) mediant-org-agenda--positions))
        "Monthly by weekday")))))

(defun mediant-org-agenda--read-rule-text (initial)
  "Edit INITIAL as rule text, retaining invalid input for correction."
  (let ((prompt "Rule (e.g. FREQ=WEEKLY;BYDAY=MO,TH): ") value)
    (while (progn
             (setq value (string-trim (read-string prompt initial)))
             (not (or (string-empty-p value) (mediant-org-agenda--parse-rule value))))
      (setq initial value
            prompt "Invalid rule. Use FREQ, INTERVAL, BYDAY, BYMONTHDAY or BYMONTH. Retry: "))
    value))

(defun mediant-org-agenda--read-rule (current)
  "Guide the user through a recurrence, preserving CURRENT unless replaced."
  (let* ((rule (and current (mediant-org-agenda--parse-rule current)))
         (old (and rule (mediant-org-agenda--rule-choice rule)))
         (patterns '(("Weekly on selected days" . "WEEKLY")
                     ("Monthly by weekday" . "MONTHLY")
                     ("Monthly on selected dates" . "MONTHLY")
                     ("Daily" . "DAILY") ("Weekly" . "WEEKLY")
                     ("Monthly" . "MONTHLY") ("Yearly" . "YEARLY")))
         (choices (append (mapcar #'car patterns) '("Edit as text")
                          (when current '("Keep current rule" "Remove rule"))))
         (completion-ignore-case t)
         (answer (completing-read "Repeat (TAB for patterns): " choices nil t nil nil
                                  (or old (and current "Keep current rule") (caar patterns))))
         (choice (assoc-string answer choices t)))
    (pcase choice
      ("Keep current rule" current)
      ("Remove rule" nil)
      ("Edit as text" (mediant-org-agenda--read-rule-text current))
      (_
       (let* ((freq (cdr (assoc choice patterns)))
              (unit (pcase freq ("DAILY" "day") ("WEEKLY" "week") ("MONTHLY" "month") ("YEARLY" "year")))
              (step (read-number (format "Every how many %ss? " unit) (or (plist-get rule :step) 1))))
         (while (not (and (integerp step) (<= 1 step 2147483647)))
           (setq step (read-number "Enter a whole number from 1 to 2147483647: " 1)))
         (let ((result (concat "FREQ=" freq (unless (= step 1) (format ";INTERVAL=%d" step))
                               (mediant-org-agenda--read-pattern choice (and (equal choice old) rule)))))
           (if (and rule (equal (mediant-org-agenda--parse-rule result) rule)) current result)))))))

(defun mediant-set-rrule (rule)
  "Set RULE on the selected timestamp, or remove it with nil.
Interactively choose a pattern and interval.  With a prefix argument,
edit the rule text directly.  Empty text removes the rule."
  (interactive
   (let ((current (mediant-property-get "RRULE")))
     (list (if current-prefix-arg (mediant-org-agenda--read-rule-text current)
             (mediant-org-agenda--read-rule current)))))
  (let ((interactivep (called-interactively-p 'interactive)))
    (unless (and interactivep (equal rule (mediant-property-get "RRULE")))
      (setq rule (mediant-property-set "RRULE" rule)))
    (when interactivep (message "%s" (or rule "Recurrence rule removed")))
    rule))

(defun mediant-toggle-skip-missed ()
  "Toggle skipping missed dates when completing an RRULE task."
  (interactive)
  (mediant-property-set "RRULE-MODE"
                        (unless (equal (downcase (or (mediant-property-get "RRULE-MODE") "")) "skip") "skip")))

(defun mediant-toggle-show-years ()
  "Toggle the elapsed year count for annual events on this heading."
  (interactive)
  (mediant-property-set "SHOW-YEARS"
                        (unless (equal (downcase (or (mediant-property-get "SHOW-YEARS") "")) "t") "t")))

(defun mediant-set-series-until (date)
  "Set the first excluded DATE, or clear it with a prefix argument."
  (interactive (list (unless current-prefix-arg (org-read-date nil nil nil "First excluded date"))))
  (mediant-property-set "SERIES-UNTIL" date))

(defun mediant-org-agenda--read-base ()
  "Read the original date, defaulting to the current agenda occurrence."
  (let ((base
         (cond
          ((derived-mode-p 'org-agenda-mode)
           (or (mediant-org-agenda--line-property 'mediant-base)
               (when-let* ((day (or (and (equal (mediant-org-agenda--line-property 'type) "upcoming-deadline")
                                         (mediant-org-agenda--line-property 'ts-date))
                                    (mediant-org-agenda--line-date))))
                 (mediant-org-agenda--abs-to-iso day))))
          ((derived-mode-p 'org-mode)
           (save-excursion
             (org-back-to-heading t)
             (save-restriction
               (narrow-to-region (point) (save-excursion (outline-next-heading) (point)))
               (when-let* ((plan (mediant-org-agenda--task-plan)))
                 (if (plist-get plan :base)
                     (mediant-org-agenda--abs-to-iso (plist-get plan :base))
                   (substring (org-element-property :raw-value (plist-get plan :stamp)) 1 11)))))))))
    (org-read-date nil nil nil "Original occurrence date" nil base)))

(defun mediant-set-exception (date override)
  "Set OVERRIDE on original DATE.  Nil clears only the override."
  (interactive
   (let* ((date (mediant-org-agenda--read-base))
          (current (mediant-property-get (concat "EXCEPTION-" date)))
          (prompt (if current (format "Change %s: " current) "Occurrence: "))
          (action (completing-read prompt '("Skip" "Shift" "Reschedule" "Restore") nil t)))
     (list date
           (pcase action
             ("Skip" "cancelled")
             ("Shift" (concat "shift " (read-string "Shift (+45m, -1h, +1d): ")))
             ("Reschedule"
              (let ((day (org-read-date nil nil nil "New date"))
                    (time (read-string "New time or range (empty keeps original): ")))
                (concat "reschedule " day (unless (string-empty-p time) (concat " " time)))))
             ("Restore" nil)))))
  (mediant-property-set (concat "EXCEPTION-" date) override))

(defun mediant-set-occurrence-note (date note)
  "Set NOTE on original DATE.  Empty input clears only the note."
  (interactive
   (let ((date (mediant-org-agenda--read-base)))
     (list date (read-string "Occurrence note: "
                             (mediant-property-get (concat "EXCEPTION-NOTE-" date))))))
  (mediant-property-set (concat "EXCEPTION-NOTE-" date) note))

;;;###autoload
(define-minor-mode mediant-org-agenda-mode
  "Toggle Mediant agenda extensions and recurring task completion."
  :global t
  :group 'mediant-org-agenda
  (if mediant-org-agenda-mode
      (progn
        (advice-add 'org-agenda-get-scheduled :around #'mediant-org-agenda--scheduled)
        (advice-add 'org-agenda-get-deadlines :around #'mediant-org-agenda--deadlines)
        (advice-add 'org-auto-repeat-maybe :around #'mediant-org-agenda--repeat-plans)
        (advice-add 'org-auto-repeat-maybe :after #'mediant-org-agenda--advance-task)
        (advice-add 'org-agenda-get-timestamps :filter-return #'mediant-org-agenda--add-rules)
        (add-hook 'org-agenda-finalize-hook #'mediant-org-agenda-apply))
    (advice-remove 'org-agenda-get-scheduled #'mediant-org-agenda--scheduled)
    (advice-remove 'org-agenda-get-deadlines #'mediant-org-agenda--deadlines)
    (advice-remove 'org-auto-repeat-maybe #'mediant-org-agenda--repeat-plans)
    (advice-remove 'org-auto-repeat-maybe #'mediant-org-agenda--advance-task)
    (advice-remove 'org-agenda-get-timestamps #'mediant-org-agenda--add-rules)
    (remove-hook 'org-agenda-finalize-hook #'mediant-org-agenda-apply)))

(provide 'mediant-org-agenda)

;;; mediant-org-agenda.el ends here
