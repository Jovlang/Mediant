;;; mediant-source.el --- Select and read live Org sources -*- lexical-binding: t; -*-

;;; Code:

(require 'cl-lib)
(require 'org)
(require 'org-element)
(require 'calendar)

(defgroup mediant nil "A read-only agenda over Org buffers." :group 'org)

(defcustom mediant-sources nil
  "Default source for `mediant'.
Nil uses the current Org buffer.  A file includes its sibling inbox.org.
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
        (unless (buffer-live-p source) (user-error "Source buffer closed"))
        (list source))
    (let ((enable-local-eval nil) buffers)
      (dolist (file (mediant--source-files source))
        (unless (file-regular-p file)
          (user-error "No such source file: %s" file))
        (let* ((live (find-buffer-visiting file))
               (buffer (if (and live (buffer-modified-p live))
                           live
                         (find-file-noselect file))))
          (cl-pushnew buffer buffers)))
      (nreverse buffers))))

(cl-defstruct mediant--stamp buffer tick heading title kind start end raw first last time end-time)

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

(defun mediant--read-stamp (heading stamp kind)
  "Return a source reference for an active STAMP of KIND under HEADING."
  (when (and stamp (memq (org-element-property :type stamp) '(active active-range)))
    (let ((start (org-element-property :begin stamp))
          (raw (org-element-property :raw-value stamp)))
      (make-mediant--stamp
       :buffer (current-buffer) :tick (buffer-chars-modified-tick)
       :first (mediant--stamp-day stamp nil) :last (mediant--stamp-day stamp t)
       :time (mediant--stamp-clock stamp nil) :end-time (mediant--stamp-clock stamp t)
       :heading (org-element-property :begin heading)
       :title (org-element-property :raw-value heading)
       :kind kind :start start :end (+ start (length raw)) :raw raw))))

(defun mediant--source-stamps ()
  "Read active timestamps in source order from the whole current Org buffer."
  (save-excursion
    (save-restriction
      (widen)
      (let (stamps)
        (org-element-map (org-element-parse-buffer) '(timestamp planning)
          (lambda (node)
            (let ((heading (org-element-lineage node '(headline))))
              (when (and heading
                         (not (cl-some (lambda (ancestor)
                                         (org-element-property :commentedp ancestor))
                                       (org-element-lineage node))))
                (if (eq (org-element-type node) 'planning)
                    (dolist (field '((:scheduled . scheduled) (:deadline . deadline)))
                      (let ((stamp (org-element-property (car field) node)))
                        (push (mediant--read-stamp heading stamp (cdr field)) stamps)))
                  (push (mediant--read-stamp heading node 'event) stamps))))))
        ;; Org stores planning fields as properties regardless of source order.
        (sort (delq nil stamps)
              (lambda (a b) (< (mediant--stamp-start a) (mediant--stamp-start b))))))))

(defun mediant--read-sources (source)
  "Read stored dates from SOURCE in file and document order."
  (cl-mapcan (lambda (buffer)
               (with-current-buffer buffer
                 (unless (derived-mode-p 'org-mode)
                   (user-error "Expected an Org buffer: %s" (buffer-name)))
                 (mediant--source-stamps)))
             (mediant--source-buffers source)))

(provide 'mediant-source)
;;; mediant-source.el ends here
