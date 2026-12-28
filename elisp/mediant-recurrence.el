;;; mediant-recurrence.el --- Bounded Mediant occurrences -*- lexical-binding: t; -*-

;;; Code:

(require 'mediant-source)

(defun mediant--inline-next (stamp day)
  "Step the inline repeater on STAMP once from DAY."
  (let ((step (mediant--stamp-step stamp)))
    (pcase (mediant--stamp-repeating stamp)
      ('day (+ day step))
      ('week (+ day (* step 7)))
      ((or 'month 'year)
       (pcase-let ((`(,m ,d ,y) (calendar-gregorian-from-absolute day)))
         (if (eq (mediant--stamp-repeating stamp) 'year)
             ;; A leap day rolls into March in a non-leap year.
             (calendar-absolute-from-gregorian (list m d (+ y step)))
           (let* ((months (+ (1- m) step))
                  (month (1+ (mod months 12)))
                  (year (+ y (/ months 12))))
             (calendar-absolute-from-gregorian
              (list month (min d (calendar-last-day-of-month month year)) year)))))))))

(defun mediant--next-base (stamp first until)
  "Find the next slot starting at FIRST, before exclusive UNTIL."
  (let ((start (mediant--stamp-first stamp))
        (rule (mediant--stamp-rule stamp))
        (unit (mediant--stamp-repeating stamp)))
    (when (and start (< (max first start) until))
      (if rule
          (mediant-org-agenda--next-rule-day rule start (mediant--stamp-time stamp)
                                              (1- first) until)
        (let ((day start))
          (if (memq unit '(day week))
              (let ((step (* (mediant--stamp-step stamp) (if (eq unit 'week) 7 1))))
                (setq day (+ start (* step (max 0 (ceiling (- first start) step))))))
            (while (< day first)
              (setq day (mediant--inline-next stamp day))))
          (and (< day until) day))))))

(defun mediant--base-days (stamp first last)
  "Collect valid unshifted slots of STAMP between FIRST and LAST inclusive."
  (let* ((until (min (1+ last) (or (mediant--stamp-until stamp) (1+ last))))
         (day (mediant--next-base stamp first until))
         days)
    (while (and day (< day until))
      (push day days)
      (setq day (if (mediant--stamp-rule stamp)
                    (mediant--next-base stamp (1+ day) until)
                  (mediant--inline-next stamp day))))
    (nreverse days)))

(defun mediant--occurrence (stamp base)
  "Copy STAMP onto BASE, applying its exception without changing source identity."
  (let* ((slot (copy-mediant--stamp stamp))
         (ex (cdr (assoc (mediant-org-agenda--abs-to-iso base) (mediant--stamp-exceptions stamp))))
         (override (plist-get ex :override))
         (original (mediant--stamp-time stamp))
         (target (mediant-org-agenda--target-for-override base original override))
         (day (or (plist-get target :date-abs) base))
         (time (or (mediant-org-agenda--time-to-minutes (plist-get target :start)) original))
         (end (mediant--stamp-end-time stamp))
         (span (- (or (mediant--stamp-last stamp) (mediant--stamp-first stamp))
                  (mediant--stamp-first stamp))))
    (setf (mediant--stamp-base slot) base
          (mediant--stamp-first slot) day
          (mediant--stamp-last slot) (+ day span)
          (mediant--stamp-time slot) time
          (mediant--stamp-end-time slot)
          (or (mediant-org-agenda--time-to-minutes (plist-get target :end))
              (and end original (mod (+ time (- end original)) 1440)) end)
          (mediant--stamp-skipped slot) (eq (plist-get override :kind) 'cancelled)
          (mediant--stamp-note slot) (plist-get ex :note))
    slot))

(defun mediant--event-slots (stamp first last)
  "Return occurrences of STAMP touching FIRST through LAST, including moves in."
  (let* ((start (mediant--stamp-first stamp))
         (lower (- first (- (or (mediant--stamp-last stamp) start) start)))
         (bases (mediant--base-days stamp lower last)))
    ;; Check only the explicit keys outside the window.  A moved date can
    ;; cross the cutoff, but the original slot must exist before it.
    (dolist (pair (mediant--stamp-exceptions stamp))
      (let ((base (mediant-org-agenda--iso-to-abs (car pair))))
        (when (and (not (<= lower base last))
                   (plist-get (cdr pair) :override)
                   (mediant--base-days stamp base base))
          (push base bases))))
    (cl-loop for base in (sort bases #'<)
             for slot = (mediant--occurrence stamp base)
             when (<= lower (mediant--stamp-first slot) last) collect slot)))

(defun mediant--remaining-event-p (stamp today)
  "Whether STAMP still has a non-skipped event on or after TODAY."
  (let* ((start (mediant--stamp-first stamp))
         (last (or (mediant--stamp-last stamp) start))
         (lower (- today (- last start)))
         (until (mediant--stamp-until stamp)))
    (cond
     ((not (mediant--stamp-repeating stamp)) (>= last today))
     ((not until) t)
     (t
      ;; Only exceptional dates can move an earlier occurrence into view.
      (or (cl-some
           (lambda (pair)
             (let ((base (mediant-org-agenda--iso-to-abs (car pair))))
               (and (< base lower) (plist-get (cdr pair) :override)
                    (mediant--base-days stamp base base)
                    (>= (mediant--stamp-last (mediant--occurrence stamp base)) today))))
           (mediant--stamp-exceptions stamp))
          (let ((base (mediant--next-base stamp lower until)) found)
            ;; At most one skipped or moved-away slot per exception.
            (while (and base (not found))
              (let ((slot (mediant--occurrence stamp base)))
                (if (and (not (mediant--stamp-skipped slot))
                         (>= (mediant--stamp-last slot) today))
                    (setq found t)
                  (setq base (mediant--next-base stamp (1+ base) until)))))
            found))))))

(defun mediant--plan-slots (stamp)
  "Return preceding skips and the first outstanding plan for STAMP.
Only explicit cancellations advance the stored slot in this read-only view."
  (if (not (mediant--stamp-repeating stamp)) (list stamp)
    (let ((base (mediant--stamp-first stamp))
          (until (mediant--stamp-until stamp))
          (rule (mediant--stamp-rule stamp))
          slots)
      (while (and base (or (not until) (< base until)))
        (let ((slot (mediant--occurrence stamp base)))
          (push slot slots)
          (setq base
                (when (mediant--stamp-skipped slot)
                  (if rule
                      (mediant-org-agenda--next-rule-day
                       rule (mediant--stamp-first stamp) (mediant--stamp-time stamp) base until)
                    (mediant--inline-next stamp base))))))
      (nreverse slots))))

(provide 'mediant-recurrence)
;;; mediant-recurrence.el ends here
