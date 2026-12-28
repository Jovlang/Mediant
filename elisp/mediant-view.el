;;; mediant-view.el --- Agenda presentation and local controls -*- lexical-binding: t; -*-

;;; Code:

(require 'mediant-agenda)

(declare-function mediant--refresh "mediant" (automatic))

(defvar-local mediant--offset 0)
(defvar-local mediant--browse nil)
(defvar-local mediant--days 7)
(defvar-local mediant--hide-empty nil)
(defvar-local mediant--hide-closed nil)
(defvar-local mediant--hide-tags nil)
(defvar-local mediant--grid nil)
(defvar-local mediant--deadlines-on-days nil)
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
             (if (equal mediant--priority "Any") priority (equal priority mediant--priority)))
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

(defun mediant--heading (key label)
  "Insert a foldable section header for KEY and LABEL.  Return non-nil if open."
  (let ((closed (and (not mediant--query) (member key mediant--folded))))
    (insert "\n" (propertize (concat (if closed "▸ " "▾ ") label)
                             'mediant-section key
                             'face (if (equal key (mediant--today)) 'highlight 'bold)
                             'mediant-day (and (integerp key) key)) "\n")
    (not closed)))

(defun mediant--redraw ()
  "Apply view changes using the current live sources."
  (setq mediant--browse nil)
  (mediant--refresh t))

(defun mediant-toggle-section ()
  "Fold or unfold the day or list at point."
  (interactive)
  (when mediant--browse (user-error "Press v to return to the agenda"))
  (when mediant--query (user-error "Clear the search to restore folds"))
  (let* ((pos (line-beginning-position))
         (header (or (get-text-property pos 'mediant-section)
                     (let ((end (previous-single-property-change pos 'mediant-section)))
                       (and end (get-text-property (1- end) 'mediant-section))))))
    (unless header (user-error "Choose a day or list"))
    (if (member header mediant--folded)
        (setq mediant--folded (delete header mediant--folded))
      (push header mediant--folded))
    (mediant--redraw)
    (goto-char (or (text-property-any (point-min) (point-max) 'mediant-section header)
                   (point-min)))))

(defun mediant-search (text)
  "Find all words in TEXT across titles, tags and enclosing projects."
  (interactive (list (read-string "Search (empty clears): " (string-join mediant--query " "))))
  (setq mediant--query (split-string text))
  (mediant--redraw))

(defun mediant-filter ()
  "Choose one filter to change, preserving the others."
  (interactive)
  (pcase (read-char-choice "Filter by [s]tatus, [p]riority or [t]ags: " '(?s ?p ?t))
    (?s (setq mediant--status
              (let ((value (completing-read "Status (empty clears): "
                                            '("NEXT" "TODO" "WAITING" "SOMEDAY/MAYBE" "DONE" "CANCELLED")
                                            nil t)))
                (unless (string-empty-p value) value))))
    (?p (setq mediant--priority
              (let ((value (completing-read "Priority (empty clears): " '("Any" "A" "B" "C") nil t)))
                (unless (string-empty-p value) value))))
    (?t (let ((tags (cl-loop for ctx being the hash-values of mediant--index
                            append (mediant--context-tags ctx))))
          (setq mediant--tags
                (completing-read-multiple "Tags (comma separated, - for untagged): "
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

(defun mediant-toggle-grid ()
  "Toggle time guides on days with timed starts."
  (interactive)
  (setq mediant--grid (not mediant--grid))
  (mediant--redraw))

(defun mediant--insert-line (target text)
  "Insert TEXT with a verified navigation TARGET and source name."
  (let* ((source (mediant--location-buffer target))
         (context (mediant--context-for target))
         (priority (mediant--context-priority context))
         (tags (unless mediant--hide-tags (mediant--context-tags context))))
    (insert (propertize
             (concat "  " text
                     (when priority (concat "  [#" priority "]"))
                     (when tags (propertize (concat "  #" (string-join tags " #")) 'face 'shadow))
                     "  "
                     (propertize (concat (buffer-name source)
                                         (if (buffer-modified-p source) "*" ""))
                                 'face 'shadow)
                     "\n")
             'mediant-target target))))

(defun mediant--occurrence-title (stamp)
  "Describe the displayed STAMP without changing its stored title."
  (let* ((base (mediant--stamp-base stamp))
         (day (mediant--stamp-first stamp))
         (years (and base (mediant--stamp-years stamp)
                     (- (nth 2 (calendar-gregorian-from-absolute base))
                        (string-to-number (substring (mediant--stamp-raw stamp) 1 5)))))
         (note (mediant--stamp-note stamp)))
    (concat (if (mediant--stamp-skipped stamp) "[Skipped] " "")
            (mediant--stamp-title stamp)
            (when (and years (> years 0)) (mediant-org-agenda--years-suffix years))
            (when (and base (/= base day))
              (concat " · from " (mediant-org-agenda--abs-to-iso base)))
            (when note (concat " · " note)))))

(defun mediant--insert-row (stamp &optional day)
  "Insert STAMP on DAY or as a stored source date."
  (let ((start (point)))
    (mediant--insert-line
     stamp (format "%-11s %-10s %s"
                   (if day (or (mediant--row-time stamp day) "") (mediant--stamp-raw stamp))
                   (mediant--stamp-kind stamp) (mediant--occurrence-title stamp)))
    (when (mediant--stamp-skipped stamp)
      (add-face-text-property start (point) 'shadow))))

(defun mediant--insert-plans (key label stamps today)
  "Display STAMPS with LABEL and a countdown relative to TODAY."
  (setq stamps (cl-remove-if-not #'mediant--matches stamps))
  (when (and stamps (mediant--heading key label))
    (dolist (stamp stamps)
      (let* ((day (mediant--stamp-first stamp))
             (days (- day today)))
        (mediant--insert-line
         stamp (format "%-6s %-10s %-11s %s"
                       (if (zerop days) "Today" (format "%dd" days))
                       (mediant--stamp-kind stamp)
                       (or (mediant--row-time stamp day) "")
                       (mediant--occurrence-title stamp)))))))

(defun mediant--insert-tasks (key label items)
  "Display task ITEMS under LABEL, including availability for deferred rows."
  (setq items (cl-remove-if-not #'mediant--matches items))
  (when (and items (mediant--heading key (format "%s · %d" label (length items))))
    (dolist (item items)
      (let* ((entry (if (consp item) (cdr item) item))
             (state (mediant--entry-state entry))
             (detail (cond ((consp item) (concat "Earliest " (car item)))
                           ((equal state "WAITING") (mediant--entry-waiting-for entry)))))
        (mediant--insert-line
         entry (concat (format "%-10s %s" state (mediant--entry-title entry))
                       (if detail (concat " · " detail) "")))))))

(defun mediant--insert-day (day stamps today)
  "Render filtered STAMPS for DAY and optional time guides relative to TODAY."
  (when (and (or stamps (not (or mediant--hide-empty mediant--query)))
             (mediant--heading day (mediant--day-label day)))
    (let* ((times (and mediant--grid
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
                      (insert (propertize (concat "  " (if (equal minute now) "Now " "")
                                                  (mediant--clock-label minute) "\n")
                                          'face (if (equal minute now) 'highlight 'shadow))))))
        (dolist (stamp stamps)
          (while (and guides (<= (car guides) (mediant--day-order stamp day))) (guide))
          (mediant--insert-row stamp day))
        (while guides (guide))))))

(defun mediant--insert-agenda (agenda today)
  "Render AGENDA for the active range relative to TODAY."
  (let ((settings (delq nil (list (and mediant--hide-empty "h hide empty")
                                  (and mediant--hide-closed "d hide closed/skipped")
                                  (and mediant--deadlines-on-days "u deadlines on days")
                                  (and mediant--grid "i time grid")
                                  (and mediant--hide-tags "# hide tags")))))
    (when settings (insert (propertize (string-join settings " · ") 'face 'shadow) "\n")))
  (let ((filters (append mediant--query (delq nil (list mediant--status mediant--priority))
                         (mapcar (lambda (tag) (concat "#" tag)) mediant--tags))))
    (when filters (insert "Filters: " (string-join filters " · ") "    x clear\n")))
  (mediant--insert-plans 'overdue "Overdue" (mediant--overview-overdue agenda) today)
  (mediant--insert-plans 'deadlines "Deadlines" (mediant--overview-deadlines agenda) today)
  (dolist (group (mediant--week (mediant--overview-calendar agenda)
                                (+ today mediant--offset) mediant--days))
    (mediant--insert-day (car group) (cl-remove-if-not #'mediant--matches (cdr group)) today))
  (mediant--insert-tasks 'tasks "Tasks" (mediant--overview-tasks agenda))
  (mediant--insert-tasks 'later "Later" (mediant--overview-later agenda))
  (mediant--insert-tasks 'waiting "Waiting for" (mediant--overview-waiting agenda))
  (mediant--insert-tasks 'someday "Someday/Maybe" (mediant--overview-someday agenda))
  (mediant--insert-tasks 'done "Done" (mediant--overview-done agenda))
  (mediant--insert-tasks 'cancelled "Cancelled" (mediant--overview-cancelled agenda))
  (unless (text-property-not-all (point-min) (point-max) 'mediant-section nil)
    (insert "\nNo matching items.\n")))

(provide 'mediant-view)
;;; mediant-view.el ends here
