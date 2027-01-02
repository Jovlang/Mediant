;;; mediant-view.el --- Agenda presentation and local controls -*- lexical-binding: t; -*-

;;; Code:

(require 'mediant-agenda)

(declare-function mediant--refresh "mediant" (automatic))

(defface mediant-today-heading
  '((((class color) (background dark)) :foreground "#88baff" :weight bold)
    (((class color) (background light)) :foreground "#155bb5" :weight bold)
    (t :weight bold))
  "Heading for the current day in the agenda." :group 'mediant)

(defface mediant-secondary
  '((((class color) (min-colors 89) (background dark)) :foreground "#adb9ca")
    (((class color) (min-colors 89) (background light)) :foreground "#515e70")
    (t :inherit default))
  "Supporting text in the agenda." :group 'mediant)

(defun mediant--detail (text)
  "Append TEXT as secondary information when present."
  (when text (propertize (concat " · " text) 'face 'mediant-secondary)))

(defun mediant--day-label (day today show-year)
  "Label absolute DAY relative to TODAY, including its year when SHOW-YEAR."
  (concat (pcase (- day today)
            (0 (mediant--text 'today))
            (1 (mediant--text 'tomorrow))
            (_ (aref (mediant--localized mediant--weekdays) (mod day 7))))
          " · " (mediant--date-label (calendar-gregorian-from-absolute day) show-year)))

(defconst mediant--statuses
  '((next . "NEXT") (todo . "TODO") (waiting . "WAITING")
    (maybe . "SOMEDAY/MAYBE") (done . "DONE") (cancelled . "CANCELLED")))

(defun mediant--status-label (state)
  "Return the localized label for STATE."
  (when-let* ((key (car (rassoc state mediant--statuses))))
    (mediant--text key)))

(defun mediant--read-status (prompt)
  "Read an agenda status with PROMPT and return its Org keyword."
  (let ((choices (mediant--choices mediant--statuses)))
    (cdr (assoc (completing-read prompt choices nil t) choices))))

(defun mediant--plan-label (kind)
  "Label planning KIND, leaving independent events unmarked."
  (pcase kind ('scheduled (mediant--text 'scheduled)) ('deadline (mediant--text 'deadline))))

(defun mediant--release-label (value &optional inline)
  "Format availability VALUE, lowercasing only the label when INLINE."
  (let ((label (mediant--text 'earliest)))
    (concat (if inline (downcase label) label) " " (mediant--short-date value))))

(defun mediant--short-date (value)
  "Format a local ISO date VALUE with an optional time."
  (let* ((date (mediant-org-agenda--iso-to-abs (substring value 0 10)))
         (parts (calendar-gregorian-from-absolute date)))
    (concat (mediant--date-label parts (>= (- date (mediant--today)) 365) t)
            (substring value 10))))

(defvar-local mediant--offset 0)
(defvar-local mediant--browse nil
  "The current source view, either dates, inbox or nil for the agenda.")
(defvar-local mediant--days 7)
(defvar-local mediant--hide-empty nil)
(defvar-local mediant--hide-closed nil)
(defvar-local mediant--hide-tags nil)
(defvar-local mediant--grid nil)
(defvar-local mediant--deadlines-on-days nil)
(defvar-local mediant--group-waiting t)
(defvar-local mediant--group-someday t)
(defvar-local mediant--folded nil)
(defvar-local mediant--query nil)
(defvar-local mediant--status nil)
(defvar-local mediant--priority nil)
(defvar-local mediant--tags nil)
(defvar-local mediant--index nil)

(defun mediant--context-for (target)
  "Find heading context for TARGET, including copied occurrences."
  (gethash (cons (mediant--location-buffer target)
                 (if (mediant--stamp-p target) (mediant--stamp-heading target)
                   (mediant--entry-start target)))
           mediant--index))

(defun mediant--nearest-project (target)
  "Return the title of the nearest project enclosing TARGET, if any."
  (car (mediant--context-projects (mediant--context-for target))))

(defun mediant--matches (item)
  "Match all active filters against ITEM without modifying the source."
  (let* ((target (if (consp item) (cdr item) item))
         (stamp (mediant--stamp-p target))
         (context (mediant--context-for target))
         (state (mediant--context-state context))
         (priority (mediant--context-priority context))
         (tags (mediant--context-tags context))
         (case-fold-search t))
    (and (or (not mediant--status)
             (if (equal mediant--status "SOMEDAY/MAYBE")
                 (member state '("MAYBE" "SOMEDAY" "SOMEDAY/MAYBE"))
               (equal state mediant--status)))
         (or (not mediant--hide-closed)
             (and (not (and stamp (mediant--stamp-skipped target)))
                  (or (member mediant--status '("DONE" "CANCELLED"))
                      (not (member state '("DONE" "CANCELLED")))
                      (and stamp (equal state "DONE") (eq (mediant--stamp-kind target) 'event)))))
         (or (not mediant--priority)
             (if (eq mediant--priority 'any) priority (equal priority mediant--priority)))
         (cl-every (lambda (tag) (if (equal tag "-") (not tags) (member tag tags)))
                   mediant--tags)
         (or (not mediant--query)
             (let ((fields (append (list (if stamp (mediant--occurrence-title target)
                                           (mediant--entry-title target)))
                                   (mediant--context-projects context)
                                   (mapcar (lambda (tag) (concat "#" tag)) tags))))
               (cl-every (lambda (word)
                           (cl-some (lambda (field) (string-match-p (regexp-quote word) field))
                                    fields))
                         mediant--query))))))

(defun mediant--space-before (spacing)
  "Set SPACING below the preceding line in pixels or a fraction of line height."
  (when (eq (char-before) ?\n)
    (put-text-property (1- (point)) (point) 'line-spacing spacing)))

(defun mediant--heading (key label &optional empty count)
  "Insert LABEL for KEY with optional COUNT.
Return non-nil when open and non-EMPTY."
  (let ((closed (and (not empty) (not mediant--query) (member key mediant--folded)))
        (today (mediant--today))
        (previous (line-beginning-position 0)))
    (cond
     ((consp key) (mediant--space-before 0.5))
     (count (when (< previous (1- (point))) (mediant--space-before 1.0)))
     ((or (equal key today)
          (and (not (bobp))
               (< previous (1- (point)))
               (or (not empty) (= key (+ today mediant--offset)))
               (not (eq (get-text-property previous 'mediant-section) 'empty))))
      (insert "\n")))
    (insert (propertize
             (concat (propertize (concat (when (consp key) "  ")
                                         (cond (empty "  ") (closed "▸ ") (t "▾ ")) label)
                                 'face (if (equal key today) 'mediant-today-heading 'bold))
                     (when count (mediant--detail (number-to-string count))))
             'mediant-section (if empty 'empty key)
             'mediant-day (and (integerp key) key)) "\n")
    (not (or empty closed))))

(defun mediant--redraw ()
  "Apply view changes using the current live sources."
  (setq mediant--browse nil)
  (mediant--refresh t))

(defun mediant-toggle-section ()
  "Fold or unfold the day or list at point."
  (interactive)
  (when mediant--browse (user-error (mediant--text 'back)
                                   (if (eq mediant--browse 'inbox) "I" "v")))
  (when mediant--query (user-error (mediant--text 'clear-search)))
  (let* ((pos (line-beginning-position))
         (header (or (get-text-property pos 'mediant-section)
                     (let ((end (previous-single-property-change pos 'mediant-section)))
                       (and end (get-text-property (1- end) 'mediant-section))))))
    (when (eq header 'empty) (user-error (mediant--text 'nothing)))
    (unless header (user-error (mediant--text 'select-day)))
    (if (member header mediant--folded)
        (setq mediant--folded (delete header mediant--folded))
      (push header mediant--folded))
    (mediant--redraw)
    (goto-char (point-min))
    (while (and (not (eobp)) (not (equal header (get-text-property (point) 'mediant-section))))
      (forward-line 1))))

(defun mediant-search (text)
  "Find all words in TEXT across titles, tags and enclosing projects."
  (interactive (list (read-string (mediant--text 'search) (string-join mediant--query " "))))
  (setq mediant--query (split-string text))
  (mediant--redraw))

(defun mediant-filter ()
  "Choose one filter to change, preserving the others."
  (interactive)
  (pcase (read-char-choice (mediant--text 'filter) '(?s ?p ?t))
    (?s (setq mediant--status
              (mediant--read-status (mediant--text 'filter-status))))
    (?p (setq mediant--priority
              (let* ((any (mediant--text 'any-priority))
                     (value (completing-read (mediant--text 'filter-priority)
                                             (cons any '("A" "B" "C")) nil t)))
                (cond ((equal value any) 'any)
                      ((not (string-empty-p value)) value)))))
    (?t (let ((tags (cl-loop for ctx being the hash-values of mediant--index
                            append (mediant--context-tags ctx))))
          (setq mediant--tags
                (completing-read-multiple (mediant--text 'filter-tags)
                                          (cons "-" (sort (delete-dups tags) #'string<)) nil t)))))
  (mediant--redraw))

(defun mediant-clear-filters ()
  "Clear search, status, priority and tag filters."
  (interactive)
  (setq mediant--query nil mediant--status nil mediant--priority nil mediant--tags nil)
  (mediant--redraw))

(defun mediant-toggle-range ()
  "Switch between seven and thirty days from the same start."
  (interactive)
  (setq mediant--days (if (= mediant--days 7) 30 7))
  (mediant--redraw))

(defun mediant-toggle-empty-days ()
  "Toggle empty calendar days."
  (interactive)
  (setq mediant--hide-empty (not mediant--hide-empty))
  (mediant--redraw))

(defun mediant-toggle-completed ()
  "Toggle completed, cancelled and skipped appearances."
  (interactive)
  (setq mediant--hide-closed (not mediant--hide-closed))
  (mediant--redraw))

(defun mediant-toggle-deadlines ()
  "Switch between deadline overview and calendar placement."
  (interactive)
  (setq mediant--deadlines-on-days (not mediant--deadlines-on-days))
  (mediant--redraw))

(defun mediant-toggle-tags ()
  "Toggle tag visibility while retaining selected filters."
  (interactive)
  (setq mediant--hide-tags (not mediant--hide-tags))
  (mediant--redraw))

(defun mediant-toggle-waiting-groups ()
  "Group waiting entries by contact or show a flat list."
  (interactive)
  (setq mediant--group-waiting (not mediant--group-waiting))
  (mediant--redraw)
  (when-let* ((pos (text-property-any (point-min) (point-max) 'mediant-section 'waiting)))
    (goto-char pos)))

(defun mediant-toggle-someday-groups ()
  "Group possibilities by effective tag or show a flat list."
  (interactive)
  (setq mediant--group-someday (not mediant--group-someday))
  (mediant--redraw)
  (when-let* ((pos (text-property-any (point-min) (point-max) 'mediant-section 'someday)))
    (goto-char pos)))

(defun mediant-toggle-grid ()
  "Toggle time guides on days with timed starts."
  (interactive)
  (setq mediant--grid (not mediant--grid))
  (mediant--redraw))

(defvar-local mediant--expanded nil)

(defun mediant--toggle-detail (kind)
  "Toggle KIND for the current appearance only."
  (let* ((pos (line-beginning-position))
         (key (get-text-property pos 'mediant-appearance))
         (detail (cons kind key)))
    (unless (and key (get-text-property pos kind))
      (user-error (mediant--text (if (eq kind 'description) 'no-description 'no-checklist))))
    (if (member detail mediant--expanded)
        (setq mediant--expanded (delete detail mediant--expanded))
      (push detail mediant--expanded))
    (mediant--refresh t)
    (goto-char (point-min))
    (while (and (not (eobp)) (not (equal key (get-text-property (point) 'mediant-appearance))))
      (forward-line 1))))

(defun mediant-toggle-description ()
  "Show or hide the current description."
  (interactive)
  (mediant--toggle-detail 'description))

(defun mediant-toggle-checklist ()
  "Show or hide the current checklist."
  (interactive)
  (mediant--toggle-detail 'checklist))

(defun mediant--insert-box (box margin)
  "Display BOX at MARGIN with its original source target."
  (let ((state (mediant--box-state box))
        (indent (+ margin (* 2 (mediant--box-depth box)))))
    (unless (and mediant--hide-closed (eq state 'on))
      (insert (propertize
               (concat (make-string indent ?\s)
                       (pcase state ('on "[X] ") ('trans "[-] ") (_ "[ ] "))
                       (mediant--box-title box) "\n")
               'wrap-prefix (make-string (+ indent 4) ?\s)
               'mediant-target box 'face (if (eq state 'on) 'mediant-secondary 'default))))))

(defface mediant-next-marker
  '((t :inherit mediant-today-heading :weight normal))
  "Blue ring for the next action." :group 'mediant)

(defun mediant--task-marker (state)
  "Return a quiet marker for a recognized task STATE."
  (pcase state
    ("NEXT" (propertize "○" 'face 'mediant-next-marker))
    ((or "TODO" "WAITING" "SOMEDAY/MAYBE" "SOMEDAY" "MAYBE")
     (propertize "○" 'face 'mediant-secondary))
    ("DONE" (propertize "✓" 'face 'mediant-secondary))
    ("CANCELLED" (propertize "×" 'face 'mediant-secondary))))

(defun mediant--insert-line (target text appearance &rest fields)
  "Insert FIELDS before TEXT for TARGET, folding details per APPEARANCE."
  (let* ((context (mediant--context-for target))
         (marker (mediant--task-marker (mediant--context-state context)))
         (indent (cond ((eq appearance 'inbox) (* 2 (min 6 (mediant--entry-level target))))
                       ((consp appearance) 4) (t 2)))
         (margin (+ indent 4))
         (prefix (concat (make-string indent ?\s)
                         (mapconcat (lambda (field) (concat field "  "))
                                    (delq nil fields) "")
                         (when marker (concat marker " "))))
         (source (mediant--location-buffer target))
         (name (concat (buffer-name source) (when (buffer-modified-p source) "*")))
         (priority (mediant--context-priority context))
         (tags (unless mediant--hide-tags
                 (let ((all (mediant--context-tags context)))
                   (if (eq (car-safe appearance) 'someday)
                       (remove (cdr appearance) all)
                     all))))
         (body (and appearance (mediant--context-body context)))
         (boxes (and appearance (mediant--context-boxes context)))
         (checked (cl-count 'on boxes :key #'mediant--box-state))
         (visible (and boxes (or (not mediant--hide-closed) (< checked (length boxes)))))
         (key (and (or body visible)
                   (list appearance source (mediant--location-start target) (mediant--location-title target)
                         (and (mediant--stamp-p target) (mediant--stamp-base target)))))
         (show-body (and body (member (cons 'description key) mediant--expanded)))
         (show-boxes (and visible (member (cons 'checklist key) mediant--expanded))))
    (insert (propertize
             (concat (propertize (concat prefix text) 'help-echo name)
                     (when priority (concat "  [#" priority "]"))
                     (when tags (propertize (concat "  #" (string-join tags " #")) 'face 'mediant-secondary))
                     (when body
                       (propertize (if show-body "  ▾" "  ▸")
                                   'face 'mediant-secondary 'help-echo (mediant--text 'body-hint)))
                     (when boxes
                       (propertize
                        (format "  %s%d/%d"
                                (cond (show-boxes "▾ ") (visible "▸ ") (t ""))
                                checked (length boxes))
                        'face 'mediant-secondary 'help-echo (and visible (mediant--text 'boxes-hint))))
                     (when (eq mediant--browse 'dates) (mediant--detail name))
                     "\n")
             'wrap-prefix (make-string (string-width prefix) ?\s)
             'mediant-target target))
    (let ((start (line-beginning-position 0)))
      (when show-body
        (let ((pad (make-string margin ?\s)))
          (insert (propertize (concat pad (string-join (split-string body "\n") (concat "\n" pad)) "\n")
                              'wrap-prefix pad 'face 'mediant-secondary 'mediant-target target))))
      (when show-boxes
        (dolist (box boxes) (mediant--insert-box box margin)))
      (when key
        (add-text-properties start (point)
                             (list 'mediant-appearance key 'description (and body t)
                                   'checklist visible))))))

(defun mediant--insert-inbox (groups)
  "Show GROUPS in source order, counting only top-level headings."
  (insert (propertize (mediant--text 'inbox) 'face 'bold)
          (mediant--detail (number-to-string (length groups))) "\n")
  (unless groups (insert (mediant--text 'empty-inbox)))
  (dolist (group groups)
    (dolist (entry group)
      (let ((title (mediant--entry-title entry)))
        (mediant--insert-line
         entry (concat (if (string-empty-p title) "…" title)
                       (mediant--detail (or (mediant--status-label (mediant--entry-state entry))
                                            (mediant--entry-custom-status entry)))
                       (mapconcat (lambda (stamp) (mediant--detail (mediant--stamp-raw stamp)))
                                  (mediant--entry-stamps entry) ""))
         'inbox)))))

(defun mediant--occurrence-title (stamp)
  "Describe the displayed STAMP without changing its stored title."
  (let* ((base (mediant--stamp-base stamp))
         (day (mediant--stamp-first stamp))
         (years (and base (mediant--stamp-years stamp)
                     (- (nth 2 (calendar-gregorian-from-absolute base))
                        (string-to-number (substring (mediant--stamp-raw stamp) 1 5)))))
         (note (mediant--stamp-note stamp)))
    (concat (if (mediant--stamp-skipped stamp) (mediant--text 'skipped) "")
            (mediant--stamp-title stamp)
            (when (and years (> years 0)) (format (mediant--text (if (= years 1) 'year 'years)) years))
            (when (and base (/= base day))
              (concat (mediant--text 'from) (mediant-org-agenda--abs-to-iso base)))
            (when note (concat " · " note)))))

(defun mediant--insert-row (stamp &optional day width)
  "Insert STAMP with a WIDTH-column clock on DAY or as a stored date."
  (let ((start (point))
        (kind (mediant--stamp-kind stamp)))
    (mediant--insert-line
     stamp (concat (mediant--occurrence-title stamp)
                   (mediant--detail (mediant--plan-label kind)))
     day (cond ((not day) (mediant--stamp-raw stamp))
               ((not width) (mediant--row-time stamp day))
               ((> width 0)
                (let ((clock (or (mediant--row-time stamp day) "")))
                  (concat clock (make-string (- width (string-width clock)) ?\s))))))
    (when (mediant--stamp-skipped stamp)
      (add-face-text-property start (point) 'mediant-secondary))))

(defface mediant-deadline-critical '((t :inherit error))
  "Deadline within three days." :group 'mediant)
(defface mediant-deadline-warning
  '((((class color) (background dark)) :foreground "orange")
    (((class color)) :foreground "DarkOrange3") (t :inherit warning))
  "Deadline within a week." :group 'mediant)
(defface mediant-deadline-caution
  '((((class color) (background dark)) :foreground "gold")
    (((class color)) :foreground "DarkGoldenrod3") (t :inherit bold))
  "Deadline within two weeks." :group 'mediant)
(defface mediant-deadline-calm '((t :inherit font-lock-constant-face))
  "More distant deadline." :group 'mediant)

(defun mediant--deadline-face (days availability)
  "Choose urgency for DAYS remaining, accounting for AVAILABILITY conflicts."
  (cond ((and availability (not (cdr availability))) 'mediant-secondary)
        ((<= days 3) 'mediant-deadline-critical)
        ((<= days 7) 'mediant-deadline-warning)
        ((<= days 14) 'mediant-deadline-caution)
        (t 'mediant-deadline-calm)))

(defun mediant--countdown (days)
  "Format the signed number of DAYS remaining."
  (if (zerop days) (mediant--text 'today) (format (mediant--text 'days) days)))

(defun mediant--insert-plans (key label stamps today &optional availability)
  "Display STAMPS under KEY and LABEL relative to TODAY, with AVAILABILITY."
  (setq stamps (cl-remove-if-not #'mediant--matches stamps))
  (when (and stamps (mediant--heading key label))
    (let* ((width (cl-loop for item in stamps
                           for days = (- (mediant--stamp-first item) today)
                           maximize (length (mediant--countdown days))))
           (column (format "%%%ds" width)))
      (dolist (stamp stamps)
        (let* ((day (mediant--stamp-first stamp))
               (days (- day today))
               (release (and availability (gethash stamp availability)))
               (face (mediant--deadline-face days release))
               (title (mediant--occurrence-title stamp))
               (countdown (propertize (format column (mediant--countdown days))
                                      'face face)))
          (mediant--insert-line
           stamp (concat (if (eq face 'mediant-secondary)
                             (propertize title 'face face)
                           title)
                         (mediant--detail (mediant--nearest-project stamp))
                         (when release
                           (mediant--detail
                            (concat (mediant--release-label (car release))
                                    (when (cdr release) (mediant--text 'late))))))
           key countdown
           (when (eq key 'overdue) (mediant--plan-label (mediant--stamp-kind stamp)))
           (mediant--row-time stamp day)))))))

(defun mediant--insert-groups (key items)
  "Group filtered ITEMS by contact or effective tag, preserving source order."
  (let ((waiting (eq key 'waiting))
        (row-gap (max 0 (1- (floor (* 0.18 (frame-char-height))))))
        (groups (make-hash-table :test 'equal))
        names)
    (dolist (entry items)
      (let ((labels (if waiting
                        (when-let* ((name (mediant--entry-waiting-for entry))
                                    (trimmed (string-trim name))
                                    ((not (string-empty-p trimmed))))
                          (list trimmed))
                      (mediant--context-tags (mediant--context-for entry)))))
        (dolist (label (or labels '(nil)))
          (let ((id (if (and waiting label) (downcase label) label)))
            (unless (gethash id groups) (push (cons id label) names))
            (push entry (gethash id groups))))))
    (dolist (pair (sort names (lambda (a b)
                                (and (car a) (or (not (car b))
                                                 (string-collate-lessp (car a) (car b) nil t))))))
      (let* ((group (cons key (car pair)))
             (rows (nreverse (gethash (car pair) groups)))
             (label (if waiting (or (cdr pair) (mediant--text 'unnamed))
                      (if (cdr pair) (concat "#" (cdr pair)) (mediant--text 'untagged)))))
        (when (mediant--heading group label nil (length rows))
          (mediant--space-before 2)
          (cl-loop for (entry . rest) on rows do
                   (mediant--insert-line entry (mediant--entry-title entry) group)
                   (when rest (mediant--space-before row-gap))))))))

(defun mediant--insert-tasks (key label items)
  "Display task ITEMS under LABEL, including availability for deferred rows."
  (setq items (cl-remove-if-not #'mediant--matches items))
  (when (and items (mediant--heading key label nil (length items)))
    (if (or (and (eq key 'waiting) mediant--group-waiting)
            (and (eq key 'someday) mediant--group-someday))
        (mediant--insert-groups key items)
      (dolist (item items)
        (let* ((entry (if (consp item) (cdr item) item))
               (state (mediant--context-state (mediant--context-for entry)))
               (detail (cond ((consp item) (mediant--release-label (car item) t))
                             ((equal state "WAITING") (mediant--entry-waiting-for entry)))))
          (mediant--insert-line
           entry (concat (mediant--entry-title entry)
                         (when (and (eq key 'later) (equal state "NEXT"))
                           (mediant--detail (mediant--text 'next-detail)))
                         (when (eq key 'later)
                           (mediant--detail (mediant--nearest-project entry)))
                         (mediant--detail detail))
           key))))))

(defun mediant--insert-day (day stamps today earliest show-year)
  "Render filtered STAMPS for DAY and time guides relative to TODAY.
Include the year in the heading when SHOW-YEAR."
  (when (mediant--heading day (mediant--day-label day today show-year) (not (or stamps earliest)))
    (let* ((width (cl-loop for stamp in stamps
                           maximize (string-width (or (mediant--row-time stamp day) ""))))
           (times (and mediant--grid
                       (cl-loop for stamp in stamps
                                for order = (mediant--day-order stamp day)
                                when (>= order 0) collect order)))
           (now (and times (= day today)
                     (+ (* 60 (string-to-number (format-time-string "%H")))
                        (string-to-number (format-time-string "%M")))))
           (guides (and times (cl-set-difference '(480 600 720 840 960 1080 1200) times))))
      (when now (setq guides (sort (cons now (remove now guides)) #'<)))
      (cl-labels ((guide ()
                    (let ((minute (pop guides)))
                      (insert (propertize (concat "  " (if (equal minute now) (mediant--text 'now) "")
                                                  (mediant--clock-label minute) "\n")
                                          'face (if (equal minute now) 'highlight 'mediant-secondary))))))
        (dolist (stamp stamps)
          (while (and guides (<= (car guides) (mediant--day-order stamp day))) (guide))
          (mediant--insert-row stamp day width))
        (while guides (guide))))
    (when earliest
      (insert (propertize (concat "  " (mediant--text 'earliest) "\n") 'face 'bold))
      (dolist (row earliest)
        (let* ((entry (cdr row))
               (state (mediant--context-state (mediant--context-for entry))))
          (mediant--insert-line
           entry (mediant--entry-title entry) 'earliest
           (cadr (split-string (car row)))
           (unless (equal state "TODO") (mediant--status-label state))))))))

(defun mediant--insert-agenda (agenda today)
  "Render AGENDA for the active range relative to TODAY."
  (let ((settings (delq nil (list (and mediant--hide-closed (mediant--text 'hide-closed))
                                  (and mediant--deadlines-on-days (mediant--text 'on-days))
                                  (and mediant--grid (mediant--text 'grid))
                                  (and mediant--hide-tags (mediant--text 'hide-tags))))))
    (when settings (insert (propertize (string-join settings " · ") 'face 'mediant-secondary) "\n")))
  (let* ((priority (if (eq mediant--priority 'any) (mediant--text 'any-priority)
                     mediant--priority))
         (filters (append mediant--query
                          (delq nil (list (mediant--status-label mediant--status) priority))
                          (mapcar (lambda (tag) (concat "#" tag)) mediant--tags))))
    (when filters
      (insert (mediant--text 'filters) (string-join filters " · ") (mediant--text 'reset))))
  (mediant--insert-plans 'overdue (mediant--text 'overdue) (mediant--overview-overdue agenda) today)
  (mediant--insert-plans 'deadlines (mediant--text 'deadlines) (mediant--overview-deadlines agenda) today
                         (mediant--overview-availability agenda))
  (let ((previous-year (nth 2 (calendar-gregorian-from-absolute today))))
    (dolist (group (mediant--week (mediant--overview-calendar agenda)
                                  (+ today mediant--offset) mediant--days))
      (let* ((day (car group))
             (stamps (cl-remove-if-not #'mediant--matches (cdr group)))
             (earliest (when (= day today)
                         (cl-remove-if-not #'mediant--matches (mediant--overview-earliest agenda)))))
        (when (or stamps earliest (not (or mediant--hide-empty mediant--query)))
          (let ((year (nth 2 (calendar-gregorian-from-absolute day))))
            (mediant--insert-day day stamps today earliest (/= previous-year year))
            (when (= day today) (insert "\n"))
            (setq previous-year year))))))
  (mediant--insert-tasks 'tasks (mediant--text 'tasks) (mediant--overview-tasks agenda))
  (mediant--insert-tasks 'later (mediant--text 'later) (mediant--overview-later agenda))
  (mediant--insert-tasks 'waiting (mediant--text 'waiting) (mediant--overview-waiting agenda))
  (mediant--insert-tasks 'someday (mediant--text 'possibilities) (mediant--overview-someday agenda))
  (mediant--insert-tasks 'done (mediant--text 'completed) (mediant--overview-done agenda))
  (mediant--insert-tasks 'cancelled (mediant--text 'cancelled-list) (mediant--overview-cancelled agenda))
  (unless (text-property-not-all (point-min) (point-max) 'mediant-section nil)
    (insert (mediant--text 'no-results))))

(provide 'mediant-view)
;;; mediant-view.el ends here
