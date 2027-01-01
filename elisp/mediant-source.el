;;; mediant-source.el --- Select and read live Org sources -*- lexical-binding: t; -*-

;;; Code:

(require 'cl-lib)
(require 'org)
(require 'org-element)
(require 'calendar)
(require 'mediant-org-agenda)

(require 'mediant-i18n)

(defcustom mediant-sources nil
  "Default source for `mediant'.
Nil uses the current Org buffer.  Files and file buffers include a sibling inbox.org.
A directory includes top-level regular Org files.  A list selects only
the named files, without adding inbox.org."
  :type '(choice (const :tag "Current Org buffer" nil)
                 file directory (repeat file))
  :group 'mediant)

(defun mediant--regular-org-file-p (path)
  "Return non-nil for regular Org files at PATH, excluding symbolic links."
  (and (string-suffix-p ".org" path t)
       (not (file-symlink-p path))
       (file-regular-p path)))

(defun mediant--source-files (source)
  "Resolve SOURCE on each refresh so directory membership stays current."
  (cond
   ((listp source) source)
   ((file-directory-p source)
    (cl-remove-if-not #'mediant--regular-org-file-p (directory-files source t)))
   (t
    (let ((inbox (expand-file-name "inbox.org" (file-name-directory source))))
      (if (mediant--regular-org-file-p inbox) (list source inbox) (list source))))))

(defun mediant--source-buffers (source)
  "Return distinct live buffers for SOURCE, retaining unsaved text."
  (if (bufferp source)
      (progn
        (unless (buffer-live-p source) (user-error (mediant--text 'source-closed)))
        (list source))
    (let ((enable-local-eval nil) buffers)
      (dolist (file (mediant--source-files source))
        (unless (file-regular-p file)
          (user-error (mediant--text 'missing) file))
        (let* ((live (find-buffer-visiting file))
               (buffer (if (and live (buffer-modified-p live))
                           live
                         (find-file-noselect file))))
          (cl-pushnew buffer buffers)))
      (nreverse buffers))))

(cl-defstruct mediant--location buffer tick title start end)
(cl-defstruct (mediant--stamp (:include mediant--location))
  heading kind raw first last time end-time repeating step signature rule until exceptions years
  base skipped note mark skip-missed scope)
(cl-defstruct (mediant--entry (:include mediant--location))
  level state project area earliest waiting-for stamps priority tags file-tags body boxes
  project-mode custom-status)

(cl-defstruct (mediant--box (:include mediant--location)) state depth)

(defun mediant--item-checkbox (item)
  "Return ITEM's checkbox state, including lowercase x on older Org versions."
  (or (org-element-property :checkbox item)
      (save-excursion
        (goto-char (org-element-property :begin item))
        (let ((case-fold-search t))
          (when (and (looking-at org-list-full-item-re) (equal (match-string 3) "[x]"))
            'on)))))

(defun mediant--section-boxes (section)
  "Return checkbox targets in direct lists under SECTION, including nested items."
  (org-element-map section 'item
    (lambda (item)
      (let* ((parents (org-element-lineage item))
             (state (mediant--item-checkbox item)))
        (when (and state
                   (cl-every (lambda (p) (memq (org-element-type p) '(item plain-list section headline org-data)))
                             parents))
          (save-excursion
            (goto-char (org-element-property :begin item))
            (when (re-search-forward (rx "[" (any " Xx-") "]") (line-end-position) t)
              (make-mediant--box
               :buffer (current-buffer) :tick (buffer-chars-modified-tick)
               :start (match-beginning 0) :end (match-end 0) :state state
               :depth (cl-count 'item parents :key #'org-element-type)
               :title (string-trim (buffer-substring-no-properties (point) (line-end-position)))))))))))

(defun mediant--literal-description (block)
  "Read original lines of BLOCK, removing Mediant indentation and escapes once."
  (save-excursion
    (goto-char (org-element-property :post-affiliated block))
    (forward-line 1)
    (let ((start (point)))
      (goto-char (org-element-property :end block))
      (forward-line (- (if (bolp) -1 0) (org-element-property :post-blank block)))
      (let ((raw (buffer-substring-no-properties start (point))))
        (string-remove-suffix "\n" (replace-regexp-in-string "^," ""
                                   (replace-regexp-in-string "^  " "" raw)))))))

(defun mediant--section-description (section)
  "Read the first run of direct prose and ordinary list items in SECTION.
A description block takes priority.  Never include a checkbox subtree."
  (let* ((children (org-element-contents section))
         (block (cl-find-if (lambda (node)
                              (and (eq (org-element-type node) 'src-block)
                                   (equal (downcase (or (org-element-property :language node) ""))
                                          "description")))
                            children)))
    (if block (mediant--literal-description block)
      (let (first last prose fallback)
        (cl-labels
            ((finish ()
               (when first
                 (let ((text (buffer-substring-no-properties first last)))
                   (when prose (throw 'description text))
                   (unless fallback (setq fallback text))))
               (setq first nil last nil))
             (lines (from to direct)
               (goto-char from)
               (while (< (point) to)
                 (cond
                  ((looking-at-p "^[ \t]*$"))
                  ((looking-at-p (rx bol (* blank)
                                     (+ "<" (= 4 digit) "-" (+ (not (any ">\n"))) ">"
                                        (optional "--<" (+ (not (any ">\n"))) ">") (* blank)) eol))
                   (finish))
                  (t
                   (unless first (setq first (point)))
                   (when direct (setq prose t))
                   (setq last (line-end-position))))
                 (forward-line 1)))
             (items (list-node)
               (dolist (item (org-element-contents list-node))
                 (goto-char (org-element-property :begin item))
                 (if (or (mediant--item-checkbox item)
                         (looking-at-p "^[ \t]*- State[ \t]+\""))
                     (finish)
                   (let ((begin (point)))
                     (dolist (child (org-element-contents item))
                       (pcase (org-element-type child)
                         ('paragraph
                          (lines (or begin (org-element-property :begin child))
                                 (org-element-property :end child) nil))
                         ('plain-list (items child))
                         (_ (finish)))
                       (setq begin nil)))))))
          (save-excursion
            (catch 'description
              (dolist (node children)
                (pcase (org-element-type node)
                  ('paragraph (lines (org-element-property :post-affiliated node)
                                     (org-element-property :end node) t))
                  ('plain-list (items node))
                  (_ (finish))))
              (finish)
              fallback)))))))

(defun mediant--stamp-day (stamp closing)
  "Read a valid local calendar day from STAMP, using the end if CLOSING."
  (let ((date (mapcar (lambda (key) (org-element-property key stamp))
                      (if closing '(:month-end :day-end :year-end)
                        '(:month-start :day-start :year-start)))))
    (when (and (cl-every #'integerp date) (calendar-date-is-valid-p date))
      (calendar-absolute-from-gregorian date))))

(defun mediant--stamp-clock (stamp closing)
  "Return local minutes since midnight of STAMP, using the end if CLOSING."
  (let ((hour (org-element-property (if closing :hour-end :hour-start) stamp))
        (minute (org-element-property (if closing :minute-end :minute-start) stamp)))
    (when (and hour minute) (+ (* hour 60) minute))))

(defun mediant--read-stamp (entry stamp kind)
  "Return a source reference for an active STAMP of KIND under ENTRY."
  (when (and stamp (memq (org-element-property :type stamp) '(active active-range)))
    (let ((start (org-element-property :begin stamp))
          (raw (org-element-property :raw-value stamp)))
      (make-mediant--stamp
       :buffer (current-buffer) :tick (buffer-chars-modified-tick)
       :signature (mediant-org-agenda--stamp-signature
                   stamp (if (eq kind 'event)
                             (save-excursion
                               (goto-char start)
                               (cond ((org-at-heading-p) "title") ((org-at-item-p) "item")
                                     ((org-at-table-p) "table") (t "text")))
                           (symbol-name kind)))
       :repeating (and (> (or (org-element-property :repeater-value stamp) 0) 0)
                       (car (memq (org-element-property :repeater-unit stamp) '(day week month year))))
       :mark (org-element-property :repeater-type stamp)
       :step (org-element-property :repeater-value stamp)
       :first (mediant--stamp-day stamp nil) :last (mediant--stamp-day stamp t)
       :time (mediant--stamp-clock stamp nil) :end-time (mediant--stamp-clock stamp t)
       :heading (mediant--entry-start entry)
       :title (mediant--entry-title entry)
       :kind kind :start start :end (+ start (length raw)) :raw raw))))

(defconst mediant--states
  '("NEXT" "TODO" "WAITING" "SOMEDAY/MAYBE" "SOMEDAY" "MAYBE" "DONE" "CANCELLED"))

(defun mediant--read-entry (node)
  "Read local fields from NODE independently of configured Org keywords."
  (let* ((start (org-element-property :begin node))
         (title (org-element-property :raw-value node))
         (case-fold-search nil)
         (keyword (or (org-element-property :todo-keyword node)
                      (save-excursion
                        (goto-char start)
                        (when (looking-at (rx (+ "*") (+ blank) (group (+ (not space))) (or blank eol)))
                          (match-string-no-properties 1)))))
         (priority (org-element-property :priority node))
         (state (car (member keyword mediant--states))))
    (when (and state (not (org-element-property :todo-keyword node))
               (string-match (concat "\\`" (regexp-quote state) "\\(?:[ \t]+\\|\\'\\)") title))
      (setq title (substring title (match-end 0)))
      ;; Org leaves the priority in the title after an unconfigured state.
      (when (string-match (rx string-start "[#" (group (in "A-Z")) "]"
                              (or (+ blank) string-end)) title)
        (setq priority (aref title (match-beginning 1))
              title (substring title (match-end 0)))))
    (make-mediant--entry
     :buffer (current-buffer) :tick (buffer-chars-modified-tick)
     :start start :end start :title title :state state
     :custom-status (unless state (org-element-property :todo-keyword node))
     :priority (when priority (char-to-string priority))
     :tags (org-element-property :tags node)
     :level (org-element-property :level node)
     :waiting-for (org-element-property :WAITING_FOR node))))

(defun mediant--project-fields (entry pairs)
  "Read local project and availability fields from ENTRY's drawer PAIRS."
  (cl-labels ((unique (key)
                (when (= 1 (cl-count key pairs :key #'car :test #'equal))
                  (downcase (string-trim (cdr (assoc key pairs)))))))
    (setf (mediant--entry-project entry) (equal (unique "PROJECT") "t")
          (mediant--entry-area entry) (cdr (assoc "AREA" pairs))
          (mediant--entry-project-mode entry) (unique "PROJECT-MODE")
          (mediant--entry-earliest entry) (cdr (assoc "EARLIEST" (reverse pairs))))))

(defun mediant--series-settings (entry pairs)
  "Resolve bare and timestamp-specific PAIRS on ENTRY in source order."
  (let* ((stamps (mediant--entry-stamps entry))
         (plans (cl-count-if-not (lambda (s) (eq (mediant--stamp-kind s) 'event)) stamps))
         (counts (make-hash-table :test 'equal)))
    (dolist (stamp stamps)
      (let* ((sig (mediant--stamp-signature stamp))
             (n (1+ (gethash sig counts 0)))
             (prefix (format "M%d-%s-" n sig))
             (scoped (concat prefix "RRULE"))
             (event (eq (mediant--stamp-kind stamp) 'event))
             (key (cond ((not event) (and (= plans 1) "RRULE"))
                        ((assoc scoped pairs) scoped)
                        ((= (length stamps) 1) "RRULE")))
             (rule (and key (not (mediant--stamp-repeating stamp))
                        (not (string-match-p ">--<" (mediant--stamp-raw stamp)))
                        (= 1 (cl-count key pairs :key #'car :test #'equal))
                        (mediant-org-agenda--parse-rule (cdr (assoc key pairs))))))
        (puthash sig n counts)
        (setf (mediant--stamp-scope stamp) prefix)
        (when rule
          (setf (mediant--stamp-rule stamp) rule
                (mediant--stamp-repeating stamp) 'rule
                (mediant--stamp-skip-missed stamp)
                (equal (downcase (or (cdr (assoc "RRULE-MODE" pairs)) "")) "skip")))
        (when (and pairs (mediant--stamp-repeating stamp))
          (let* ((props (mediant-org-agenda--scoped-pairs pairs prefix))
                 (until (mediant-org-agenda-read-series-until nil props)))
            (setf (mediant--stamp-until stamp) (and until (mediant-org-agenda--iso-to-abs until))
                  (mediant--stamp-exceptions stamp) (mediant-org-agenda-read-exceptions nil props)
                  (mediant--stamp-years stamp)
                  (and (equal (cdr (assoc "SHOW-YEARS" props)) "t")
                       (mediant--annual-event-p stamp entry)))))))))

(defun mediant--annual-event-p (stamp entry)
  "Whether STAMP in ENTRY can display elapsed years."
  (let ((rule (mediant--stamp-rule stamp)))
    (and (eq (mediant--stamp-kind stamp) 'event) (not (mediant--entry-state entry))
         (or (and (eq (mediant--stamp-repeating stamp) 'year)
                  (= (mediant--stamp-step stamp) 1))
             (and (equal (plist-get rule :freq) "YEARLY")
                  (= (plist-get rule :step) 1))))))

(defun mediant--source-entries (&optional restricted)
  "Read the outline, respecting the current narrowing when RESTRICTED."
  (save-excursion
    (save-restriction
      (unless restricted (widen))
      (let ((properties (make-hash-table :test 'eq)) entries current file-tags)
        (org-element-map (org-element-parse-buffer) '(headline section timestamp planning keyword)
          (lambda (node)
            (pcase (org-element-type node)
              ('keyword
               (when (and (equal (org-element-property :key node) "FILETAGS")
                          (or current (not (org-element-lineage node '(headline)))))
                 (setq file-tags (append file-tags (split-string (org-element-property :value node)
                                                                 "[:[:space:]]+" t)))))
              ('headline
               (setq current nil)
               (unless (cl-some (lambda (ancestor) (org-element-property :commentedp ancestor))
                                (org-element-lineage node nil t))
                 (setq current (mediant--read-entry node))
                 (push current entries)))
              ('section
               (when current
                 (setf (mediant--entry-body current)
                       (let ((body (mediant--section-description node)))
                         (when (and body (string-match-p "[^[:space:]]" body)) body))
                       (mediant--entry-boxes current) (mediant--section-boxes node))
                 (puthash current (mediant-org-agenda--drawer-pairs node) properties)))
              (_
               (when (and current (not (org-element-lineage node '(drawer property-drawer))))
                 (if (eq (org-element-type node) 'planning)
                     (dolist (field '((:scheduled . scheduled) (:deadline . deadline)))
                       (let ((stamp (org-element-property (car field) node)))
                         (push (mediant--read-stamp current stamp (cdr field))
                               (mediant--entry-stamps current))))
                   (push (mediant--read-stamp current node 'event)
                         (mediant--entry-stamps current))))))))
        (dolist (entry entries)
          (setf (mediant--entry-file-tags entry) file-tags
                (mediant--entry-stamps entry)
                (sort (delq nil (mediant--entry-stamps entry))
                      (lambda (a b) (< (mediant--stamp-start a) (mediant--stamp-start b)))))
          (let ((pairs (gethash entry properties)))
            (mediant--project-fields entry pairs)
            (mediant--series-settings entry pairs)))
        (nreverse entries)))))

(defun mediant--stored-dates (entries)
  "Flatten ENTRIES into source order without modifying their lists."
  (cl-loop for entry in entries append (mediant--entry-stamps entry)))

(defun mediant--read-sources (source)
  "Read headings from SOURCE in file and document order."
  (cl-mapcan (lambda (buffer)
               (with-current-buffer buffer
                 (unless (derived-mode-p 'org-mode)
                   (user-error (mediant--text 'org-buffer) (buffer-name)))
                 (mediant--source-entries)))
             (mediant--source-buffers source)))

(provide 'mediant-source)
;;; mediant-source.el ends here
