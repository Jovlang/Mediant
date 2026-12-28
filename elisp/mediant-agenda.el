;;; mediant-agenda.el --- Project stored dates onto local days -*- lexical-binding: t; -*-

;;; Code:

(require 'mediant-source)

(defun mediant--today ()
  "Return today's absolute local calendar day."
  (calendar-absolute-from-gregorian (calendar-current-date)))

(defun mediant--day-label (day)
  "Format absolute DAY without elapsed-time arithmetic."
  (pcase-let ((`(,month ,date ,year) (calendar-gregorian-from-absolute day)))
    (format-time-string "%A  %Y-%m-%d" (encode-time 0 0 12 date month year))))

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

(defun mediant--week (stamps first)
  "Group STAMPS into seven days starting at FIRST, preserving ties."
  (cl-loop for day from first below (+ first 7)
           collect
           (cons day
                 (cl-stable-sort
                  (cl-loop for stamp in stamps
                           for start = (mediant--stamp-first stamp)
                           when (and start (<= start day (or (mediant--stamp-last stamp) start)))
                           collect stamp)
                  #'< :key (lambda (stamp) (mediant--day-order stamp day))))))

(provide 'mediant-agenda)
;;; mediant-agenda.el ends here
