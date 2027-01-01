;;; mediant-edit.el --- Source edits from the Mediant agenda -*- lexical-binding: t; -*-

;;; Code:

(require 'mediant-view)
(declare-function mediant--refresh "mediant" (automatic))
(declare-function mediant--restore-row "mediant" (text line column))

(defcustom mediant-auto-save t
  "Save edits from the Mediant agenda when all affected files were clean.
Set to nil to review changes with \\[mediant-save-sources] instead.
Ordinary Org capture follows its template's save settings."
  :type 'boolean
  :group 'mediant)

(defvar-local mediant--edited-sources nil)

(defun mediant--pending-sources ()
  "Return modified buffers edited through this agenda."
  (cl-remove-if-not (lambda (source)
                      (and (buffer-live-p source) (buffer-modified-p source)))
                    mediant--edited-sources))

(defun mediant--check-disk (source)
  "Refuse changes to SOURCE if its visited file has changed externally."
  (when (and buffer-file-name (not (verify-visited-file-modtime source)))
    (user-error (mediant--text 'disk))))

(defun mediant--can-auto-save-p (source)
  "Check SOURCE before editing, so unrelated changes stay unsaved."
  (and mediant-auto-save (buffer-file-name source) (not (buffer-modified-p source))))

(defun mediant--finish-edit (sources auto-save &optional rescan)
  "Track SOURCES in save order, then refresh even if AUTO-SAVE fails.
RESCAN after capture to include a newly created inbox."
  (setq mediant--edited-sources (delete-dups (append sources mediant--edited-sources)))
  (unwind-protect
      (when auto-save
        ;; Save a move's destination before removing the original on disk.
        (dolist (source sources)
          (with-current-buffer source
            (when (buffer-modified-p)
              (mediant--check-disk source)
              (save-buffer)
              (when (buffer-modified-p)
                (user-error (mediant--text 'save-failed) (buffer-name)))))))
    (setq mediant--edited-sources (mediant--pending-sources))
    (mediant--refresh (not rescan))))

(defun mediant-save-sources ()
  "Offer to save each source edited from this agenda, including any other edits."
  (interactive)
  (let ((sources (mediant--pending-sources)))
    (unless sources (user-error (mediant--text 'no-changes)))
    (dolist (source sources)
      (when (and (buffer-live-p source)
                 (y-or-n-p (format (mediant--text 'confirm) (buffer-name source))))
        (with-current-buffer source
          (mediant--check-disk source)
          (save-buffer))))
    (setq mediant--edited-sources (mediant--pending-sources))
    (mediant--refresh t)))

(defun mediant--verified-source (target)
  "Return the live Org buffer for TARGET if its snapshot is still current."
  (unless target (user-error (mediant--text 'select-row)))
  (let ((source (mediant--location-buffer target)))
    (unless (and (buffer-live-p source)
                 (with-current-buffer source (derived-mode-p 'org-mode))
                 (equal (mediant--location-tick target) (buffer-chars-modified-tick source)))
      (user-error (mediant--text 'stale)))
    source))

(defun mediant--write-status (entry state)
  "Replace ENTRY's exact task keyword with STATE without running repeat hooks."
  (let ((previous (mediant--entry-state entry))
        (case-fold-search nil))
    (unless (and previous (member state mediant--states))
      (user-error (mediant--text 'select-status)))
    (when (member state '("SOMEDAY" "MAYBE")) (setq state "SOMEDAY/MAYBE"))
    (unless (or (equal previous state)
                (and (equal state "SOMEDAY/MAYBE") (member previous '("SOMEDAY" "MAYBE"))))
      (goto-char (mediant--entry-start entry))
      (unless (looking-at (concat "^\\*+[ \t]+\\(" (regexp-quote previous) "\\)\\(?:[ \t]\\|$\\)"))
        (user-error (mediant--text 'status-changed)))
      (replace-match state t t nil 1)
      (when (member state '("DONE" "CANCELLED"))
        (mediant--log-state entry state)))))

(defun mediant--log-state (entry state)
  "Record STATE for ENTRY without changing its task keyword."
  (goto-char (mediant--entry-start entry))
  (save-excursion
    (forward-line 1)
    (when (org-at-planning-p) (forward-line 1))
    (let ((case-fold-search t))
      (when (and (looking-at-p "^[ \t]*:PROPERTIES:[ \t]*$")
                 (not (re-search-forward "^[ \t]*:END:[ \t]*$"
                                         (save-excursion (outline-next-heading) (point)) t)))
        (user-error (mediant--text 'drawer)))))
  ;; Default to LOGBOOK locally.  Org handles custom drawer names, inherited
  ;; LOG_INTO_DRAWER overrides and the user's preferred log order.
  (let ((org-log-into-drawer (or org-log-into-drawer t)))
    (goto-char (org-log-beginning t))
    (unless (bolp) (insert "\n"))
    ;; Org positions us just after the opening line or before the closing
    ;; line.  Copy its literal whitespace, including tabs.
    (when (org-log-into-drawer)
      (insert (save-excursion
                (when org-log-states-order-reversed (forward-line -1))
                (buffer-substring-no-properties (line-beginning-position)
                                                (progn (back-to-indentation) (point)))))))
  (insert (format "- State %-12S from %-12S %s\n" state (mediant--entry-state entry)
                  (format-time-string "[%Y-%m-%d %a %H:%M]"))))

(defun mediant--toggle-box (box)
  "Change only the marker for BOX."
  (goto-char (mediant--box-start box))
  (unless (looking-at (rx "[" (any " Xx-") "]")) (user-error (mediant--text 'box-changed)))
  (replace-match (if (eq (mediant--box-state box) 'on) "[ ]" "[X]") t t))

(defun mediant--successor (stamp today minute)
  "Return the next unskipped base of STAMP after completion TODAY at MINUTE."
  (let* ((current (car (last (mediant--plan-slots stamp))))
         (base (and current (not (mediant--stamp-skipped current)) (mediant--stamp-base current)))
         (until (mediant--stamp-until stamp))
         (time (mediant--stamp-time stamp))
         (rule (mediant--stamp-rule stamp)))
    (when base
      (if rule
          (mediant-org-agenda--next-rule-day
           rule (mediant--stamp-first stamp) time base until
           (mediant--stamp-skip-missed stamp) (mediant--stamp-exceptions stamp))
        (let ((next (pcase (mediant--stamp-mark stamp)
                      ('restart (mediant--inline-next stamp today))
                      ('catch-up
                       (mediant--next-base stamp (max (1+ base) (if (> (or time 0) minute)
                                                                   today (1+ today)))
                                           (or until (calendar-absolute-from-gregorian '(1 1 10000)))))
                      (_ (mediant--inline-next stamp base)))))
          (while (and next (or (not until) (< next until))
                      (mediant--stamp-skipped (mediant--occurrence stamp next)))
            (setq next (mediant--inline-next stamp next)))
          (and next (or (not until) (< next until)) next))))))

(defun mediant--replace-date (day)
  "Replace date at the opening bracket with DAY, retaining optional weekday."
  (unless (<= 1 day (calendar-absolute-from-gregorian '(12 31 9999)))
    (user-error (mediant--text 'date-range)))
  (forward-char 1)
  (delete-char 10)
  (insert (mediant-org-agenda--abs-to-iso day))
  (when (looking-at "[ \t]+\\([[:alpha:].]+\\)")
    (replace-match (calendar-day-name (calendar-gregorian-from-absolute day) t) t t nil 1)))

(defun mediant--rename-scope (old new)
  "Move direct property keys from OLD to NEW in the narrowed heading."
  (unless (equal old new)
    (let ((locations (make-hash-table :test 'equal)))
      (mediant-org-agenda--drawer-pairs (org-element-parse-buffer) locations)
      (maphash
       (lambda (key markers)
         (when (string-prefix-p old key)
           (when (gethash (concat new (substring key (length old))) locations)
             (user-error (mediant--text 'conflict)))
           (goto-char (car markers))
           (beginning-of-line)
           (when (looking-at (concat "[ \t]*:\\(" (regexp-quote old) "\\)"))
             (replace-match new t t nil 1))))
       locations))))

(defun mediant--advance-plan (stamp day minute)
  "Move the stored plan STAMP to DAY, using MINUTE for timed restarts."
  (let ((start (mediant--stamp-start stamp))
        (time (mediant--stamp-time stamp))
        (end (mediant--stamp-end-time stamp)))
    (goto-char start)
    (unless (looking-at (regexp-quote (mediant--stamp-raw stamp)))
      (user-error (mediant--text 'plan-changed)))
    (when (search-forward ">--<" (mediant--stamp-end stamp) t)
      (backward-char)
      (mediant--replace-date (+ day (- (mediant--stamp-last stamp) (mediant--stamp-first stamp)))))
    (goto-char start)
    (mediant--replace-date day)
    (when (and time (eq (mediant--stamp-mark stamp) 'restart))
      (unless (looking-at "[ \t]+\\([0-9]+:[0-9]+\\)\\(?:-\\([0-9]+:[0-9]+\\)\\)?")
        (user-error (mediant--text 'missing-time)))
      (let ((from (match-beginning 1)) (to (match-end 0)) (range (match-beginning 2)))
        (delete-region from to)
        (goto-char from)
        (insert (mediant--clock-label minute))
        (when range (insert "-" (mediant--clock-label (mod (+ minute (- end time)) 1440))))))
    (goto-char start)
    (let* ((scope (mediant--stamp-scope stamp))
           (sig (mediant-org-agenda--stamp-signature
                 (org-element-timestamp-parser) (symbol-name (mediant--stamp-kind stamp)))))
      (unless sig (user-error (mediant--text 'verify)))
      (mediant--rename-scope scope (concat (substring scope 0 (1+ (string-match "-" scope))) sig "-")))))

(defun mediant--complete (entry)
  "Complete or reopen ENTRY, advancing all repeating plans together."
  (if (member (mediant--entry-state entry) '("DONE" "CANCELLED"))
      (mediant--write-status entry "TODO")
    (let* ((now (decode-time))
           (today (calendar-absolute-from-gregorian (list (nth 4 now) (nth 3 now) (nth 5 now))))
           (minute (+ (* 60 (nth 2 now)) (nth 1 now)))
           advanced)
      ;; Work backwards so changing a weekday cannot invalidate a later span.
      (dolist (stamp (reverse (mediant--entry-stamps entry)))
        (when (and (not (eq (mediant--stamp-kind stamp) 'event)) (mediant--stamp-repeating stamp))
          (when-let* ((day (mediant--successor stamp today minute)))
            (mediant--advance-plan stamp day minute)
            (setq advanced t))))
      (if advanced
          (progn
            (goto-char (point-min))
            (mediant-org-agenda--reset-checklist)
            (mediant--log-state entry "DONE"))
        (mediant--write-status entry "DONE")))))

(defun mediant--follow-edit (location line)
  "Keep point on LOCATION's nearest surviving appearance to LINE."
  (let ((source (mediant--location-buffer location))
        (start (mediant--location-start location))
        (box (mediant--box-p location))
        best distance)
    (goto-char (point-min))
    (let ((number 1))
      (while (not (eobp))
        (let ((row (get-text-property (point) 'mediant-target)))
          (when (and row (eq source (mediant--location-buffer row))
                     (eq box (mediant--box-p row))
                     (= start (if (mediant--stamp-p row) (mediant--stamp-heading row)
                                (mediant--location-start row)))
                     (or (not best) (< (abs (- number line)) distance)))
            (setq best (point) distance (abs (- number line)))))
        (forward-line 1)
        (setq number (1+ number))))
    ;; Avoid putting a different task under the next completion keystroke.
    (goto-char (or best (point-min)))))

(defun mediant--apply-edit (target operation &optional keep-row)
  "Run OPERATION on validated TARGET as one undoable Org buffer change.
With KEEP-ROW, restore the agenda position instead of following TARGET."
  (let* ((source (mediant--verified-source target))
         (auto-save (mediant--can-auto-save-p source))
         (box (mediant--box-p target))
         (entry (unless box (mediant--context-entry (mediant--context-for target))))
         (line (line-number-at-pos))
         (column (current-column))
         (window (and keep-row (get-buffer-window (current-buffer))))
         ;; Rebuilding the agenda resets window-start.  Count visual rows
         ;; so wrapped titles above point do not shift the cursor.
         (row (when (and window (<= (window-start window) (point)))
                (save-excursion
                  (vertical-motion 0 window)
                  (count-screen-lines (window-start window) (point) nil window)))))
    (when (and (not box) (not (mediant--entry-state entry)))
      (user-error (mediant--text 'select-box)))
    (with-current-buffer source
      (barf-if-buffer-read-only)
      (mediant--check-disk source)
      (save-excursion
        (save-restriction
          (widen)
          (goto-char (mediant--location-start (or entry target)))
          (when entry
            (narrow-to-region (point) (save-excursion (outline-next-heading) (point))))
          (undo-boundary)
          (atomic-change-group (funcall operation (or entry target)))
          (undo-boundary))))
    (unless (= (mediant--location-tick target) (buffer-chars-modified-tick source))
      (mediant--finish-edit (list source) auto-save)
      (if keep-row
          (progn
            (mediant--restore-row "" line column)
            (when (and row (window-live-p window) (eq (window-buffer window) (current-buffer)))
              (save-excursion
                (vertical-motion (- row) window)
                (set-window-start window (point)))))
        (mediant--follow-edit (or entry target) line))
      (message (mediant--text (if auto-save 'saved 'updated)) (buffer-name source)))))

(defun mediant-toggle-done ()
  "Toggle the checkbox at point, or complete or reopen the selected task."
  (interactive)
  (let ((target (get-text-property (line-beginning-position) 'mediant-target)))
    (when (and (mediant--stamp-p target) (mediant--stamp-skipped target))
      (user-error (mediant--text 'active)))
    (mediant--apply-edit target (if (mediant--box-p target) #'mediant--toggle-box #'mediant--complete) t)))

(defun mediant-set-status ()
  "Set the selected task's keyword without advancing any planning dates."
  (interactive)
  (let ((target (get-text-property (line-beginning-position) 'mediant-target)))
    (unless (and target (not (mediant--box-p target))
                 (mediant--context-state (mediant--context-for target)))
      (user-error (mediant--text 'select-task)))
    (when-let* ((state (mediant--read-status (mediant--text 'status-prompt))))
      (mediant--apply-edit target (lambda (entry) (mediant--write-status entry state))))))

(provide 'mediant-edit)
;;; mediant-edit.el ends here
