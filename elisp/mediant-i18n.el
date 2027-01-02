;;; mediant-i18n.el --- Standalone agenda translations -*- lexical-binding: t; -*-

;;; Code:

(defgroup mediant nil "An agenda over live Org buffers." :group 'org)

(defcustom mediant-language 'nb
  "Language for the standalone agenda and entry menu.
Use `mediant-set-language' to switch languages during a session."
  :type '(choice (const :tag "Norsk bokmål" nb)
                 (const :tag "English" en)
                 (const :tag "Italiano" it)
                 (const :tag "Deutsch" de))
  :group 'mediant)

(defconst mediant--translations
  '((today ["I dag" "Today" "Oggi" "Heute"])
    (tomorrow ["I morgen" "Tomorrow" "Domani" "Morgen"])
    (date ["%d. %s" "%d %s" "%d %s" "%d. %s"])
    (next ["Neste" "Next" "Prossima" "Als Nächstes"])
    (next-detail ["neste" "next" "prossima" "als Nächstes"])
    (todo ["Oppgave" "Todo" "Impegno" "Verpflichtung"])
    (waiting ["Venter" "Waiting" "In attesa" "Wartet"])
    (maybe ["Mulighet" "Someday/Maybe" "Possibilità" "Möglichkeit"])
    (done ["Ferdig" "Done" "Completata" "Erledigt"])
    (cancelled ["Avlyst" "Cancelled" "Annullata" "Abgebrochen"])
    (scheduled ["planlagt" "scheduled" "pianificato" "geplant"])
    (deadline ["frist" "deadline" "scadenza" "Frist"])
    (earliest ["Tidligst" "Earliest" "Non prima del" "Frühestens"])
    (any-priority ["Alle med prioritet" "Any priority" "Qualsiasi priorità" "Beliebige Priorität"])
    (back ["Trykk %s for å gå tilbake til agendaen"
            "Press %s to return to the agenda"
            "Premi %s per tornare all’agenda"
            "Mit %s zurück zur Agenda"])
    (clear-search ["Tøm søket for å gjenopprette sammenfolding"
                    "Clear the search to restore folding"
                    "Cancella la ricerca per ripristinare le sezioni chiuse"
                    "Suche löschen, um die Gliederung wiederherzustellen"])
    (nothing ["Ingenting å folde sammen" "Nothing to fold" "Niente da comprimere" "Nichts zum Einklappen"])
    (select-day ["Velg en dag eller liste"
                  "Select a day or list"
                  "Scegli un giorno o un elenco"
                  "Tag oder Liste auswählen"])
    (search ["Søk (tomt felt fjerner søket): "
              "Search (empty to clear): "
              "Cerca (vuoto per cancellare): "
              "Suche (leer zum Löschen): "])
    (filter ["Filtrer på [s]tatus, [p]rioritet eller e[t]iketter: "
              "Filter by [s]tatus, [p]riority or [t]ags: "
              "Filtra per [s]tato, [p]riorità o e[t]ichette: "
              "Filtern nach [s] Status, [p] Priorität oder [t] Tags: "])
    (filter-status ["Status (tomt felt fjerner filteret): "
                     "Status (empty to clear): "
                     "Stato (vuoto per rimuovere il filtro): "
                     "Status (leer zum Löschen): "])
    (filter-priority ["Prioritet (tomt felt fjerner filteret): "
                       "Priority (empty to clear): "
                       "Priorità (vuoto per rimuovere il filtro): "
                       "Priorität (leer zum Löschen): "])
    (filter-tags ["Etiketter (kommadelt, - for uten etiketter): "
                   "Tags (comma-separated, - for untagged): "
                   "Etichette (separate da virgole, - senza etichette): "
                   "Tags (kommagetrennt, - für Einträge ohne Tags): "])
    (no-description ["Ingen beskrivelse på denne linjen"
                      "No description on this line"
                      "Nessuna descrizione su questa riga"
                      "Keine Beschreibung in dieser Zeile"])
    (no-checklist ["Ingen sjekkliste på denne linjen"
                    "No checklist on this line"
                    "Nessuna lista di controllo su questa riga"
                    "Keine Checkliste in dieser Zeile"])
    (body-hint ["b viser eller skjuler beskrivelsen"
                 "b toggles the description"
                 "b mostra o nasconde la descrizione"
                 "b blendet die Beschreibung ein oder aus"])
    (boxes-hint ["c viser eller skjuler sjekklisten"
                  "c toggles the checklist"
                  "c mostra o nasconde la lista di controllo"
                  "c blendet die Checkliste ein oder aus"])
    (skipped ["[Hoppet over] " "[Skipped] " "[Saltata] " "[Übersprungen] "])
    (year [" (%d år)" " (%d year)" " (%d anno)" " (%d Jahr)"])
    (years [" (%d år)" " (%d years)" " (%d anni)" " (%d Jahre)"])
    (from [" · fra " " · from " " · dal " " · vom "])
    (days ["%dd" "%dd" "%dg" "%dT"])
    (late [" (etter fristen)" " (after deadline)" " (oltre la scadenza)" " (nach der Frist)"])
    (unnamed ["Ikke angitt" "Unspecified" "Non specificato" "Nicht angegeben"])
    (untagged ["Uten etiketter" "Untagged" "Senza etichette" "Ohne Tags"])
    (now ["Nå " "Now " "Ora " "Jetzt "])
    (hide-closed ["d skjul avsluttede og utelatte"
                   "d hide completed and skipped"
                   "d nascondi completate e saltate"
                   "d Erledigte und übersprungene ausblenden"])
    (on-days ["u frister på dato" "u deadlines on calendar days" "u scadenze nel calendario" "u Fristen im Kalender"])
    (grid ["i tidslinje" "i timeline" "i linea temporale" "i Zeitleiste"])
    (hide-tags ["# skjul etiketter" "# hide tags" "# nascondi etichette" "# Tags ausblenden"])
    (filters ["Filtre: " "Filters: " "Filtri: " "Filter: "])
    (reset ["    x nullstill\n" "    x reset\n" "    x azzera\n" "    x zurücksetzen\n"])
    (overdue ["Forfalt" "Overdue" "Scaduto" "Überfällig"])
    (deadlines ["Frister" "Deadlines" "Scadenze" "Fristen"])
    (inbox ["Innboks" "Inbox" "Posta in arrivo" "Eingang"])
    (empty-inbox ["Innboksen er tom. Trykk a for å skrive et notat."
                  "Inbox is empty. Press a to capture a note."
                  "La posta in arrivo è vuota. Premi a per scrivere una nota."
                  "Der Eingang ist leer. Mit a eine Notiz erfassen."])
    (tasks ["Når jeg har tid" "Tasks" "Attività" "Aufgaben"])
    (later ["Senere" "Later" "Più avanti" "Später"])
    (possibilities ["Muligheter" "Someday/Maybe" "Possibilità" "Möglichkeiten"])
    (completed ["Ferdige" "Done" "Completate" "Erledigt"])
    (cancelled-list ["Avlyste" "Cancelled" "Annullate" "Abgebrochen"])
    (no-results ["\nIngen treff.\n" "\nNo matches.\n" "\nNessun risultato.\n" "\nKeine Treffer.\n"])
    (widen ["Utvid kildebufferen for å gå til denne linjen"
             "Widen the source buffer to visit this line"
             "Allarga il buffer di origine per andare a questa riga"
             "Einschränkung im Quellpuffer aufheben, um zu dieser Zeile zu springen"])
    (paused ["Mediant er satt på pause: %s. Trykk g for å prøve igjen"
              "Mediant paused: %s. Press g to retry"
              "Mediant in pausa: %s. Premi g per riprovare"
              "Mediant pausiert: %s. Mit g erneut versuchen"])
    (closed ["Kilden er lukket" "Source closed" "Origine chiusa" "Quelle geschlossen"])
    (stored ["Mediant · Lagrede datoer"
              "Mediant · Stored dates"
              "Mediant · Date salvate"
              "Mediant · Gespeicherte Daten"])
    (range ["Mediant · %d dager" "Mediant · %d days" "Mediant · %d giorni" "Mediant · %d Tage"])
    (unsaved ["Ulagret: " "Unsaved: " "Modifiche non salvate: " "Ungespeichert: "])
    (save ["    C-c C-s lagre\n" "    C-c C-s save\n" "    C-c C-s salva\n" "    C-c C-s speichern\n"])
    (empty-dates ["Ingen aktive tidsstempler.\n"
                   "No active timestamps.\n"
                   "Nessuna data attiva.\n"
                   "Keine aktiven Zeitstempel.\n"])
    (source ["Org-fil eller mappe: "
              "Org file or directory: "
              "File o cartella Org: "
              "Org-Datei oder Verzeichnis: "])
    (in-use ["Bufferen *Mediant* er allerede i bruk"
              "Buffer *Mediant* is already in use"
              "Il buffer *Mediant* è già in uso"
              "Der Puffer *Mediant* wird bereits verwendet"])
    (source-closed ["Kildebufferen er lukket" "Source buffer closed" "Buffer di origine chiuso" "Quellpuffer geschlossen"])
    (missing ["Finner ikke kildefilen %s"
               "Source file %s not found"
               "File di origine %s non trovato"
               "Quelldatei %s nicht gefunden"])
    (org-buffer ["Forventet en Org-buffer: %s"
                  "Expected an Org buffer: %s"
                  "Previsto un buffer Org: %s"
                  "Org-Puffer erwartet: %s"])
    (disk ["Filen er endret på disken. Sammenlign innholdet før du redigerer eller lagrer"
            "File changed on disk. Compare before editing or saving"
            "File modificato su disco. Confronta prima di modificare o salvare"
            "Datei auf dem Datenträger geändert. Vor dem Bearbeiten oder Speichern vergleichen"])
    (no-changes ["Ingen ulagrede endringer i agendaen"
                  "No unsaved agenda changes"
                  "Nessuna modifica da salvare nell’agenda"
                  "Keine ungespeicherten Änderungen in der Agenda"])
    (confirm ["Lagre alle endringer i %s? "
               "Save all changes in %s? "
               "Salvare tutte le modifiche in %s? "
               "Alle Änderungen in %s speichern? "])
    (select-row ["Velg en linje i agendaen"
                  "Select an agenda row"
                  "Scegli una riga dell’agenda"
                  "Eine Zeile in der Agenda auswählen"])
    (stale ["Kilden er endret. Trykk g for å oppdatere og velg linjen på nytt"
             "Source changed. Press g to refresh and select the row again"
             "Origine modificata. Premi g per aggiornare e riseleziona la riga"
             "Quelle geändert. Mit g aktualisieren und Zeile erneut auswählen"])
    (select-status ["Velg en oppgave med Mediant-status"
                     "Select a task with a Mediant status"
                     "Scegli un’attività con uno stato Mediant"
                     "Aufgabe mit Mediant-Status auswählen"])
    (status-changed ["Oppgavestatusen er endret"
                      "Task status changed"
                      "Stato dell’attività modificato"
                      "Aufgabenstatus geändert"])
    (drawer ["Egenskapsblokken mangler :END:"
              "Property drawer is missing :END:"
              "Manca :END: nel blocco delle proprietà"
              "Im Eigenschaftsblock fehlt :END:"])
    (box-changed ["Avkrysningsboksen er endret" "Checkbox changed" "Casella modificata" "Kontrollkästchen geändert"])
    (date-range ["Neste dato er utenfor det støttede tidsrommet"
                  "Next date outside supported range"
                  "Data successiva fuori dall’intervallo supportato"
                  "Nächstes Datum außerhalb des unterstützten Zeitraums"])
    (conflict ["Motstridende gjentakelsesregler"
                "Conflicting recurrence rules"
                "Regole di ripetizione in conflitto"
                "Widersprüchliche Wiederholungsregeln"])
    (plan-changed ["Planleggingsdatoen er endret"
                    "Planning date changed"
                    "Data di pianificazione modificata"
                    "Planungsdatum geändert"])
    (missing-time ["Finner ikke det planlagte tidspunktet"
                    "Planned time not found"
                    "Ora pianificata non trovata"
                    "Geplante Uhrzeit nicht gefunden"])
    (verify ["Kan ikke bekrefte den nye planleggingsdatoen"
              "Cannot verify the new planning date"
              "Impossibile verificare la nuova data di pianificazione"
              "Neues Planungsdatum lässt sich nicht bestätigen"])
    (select-box ["Velg en oppgave eller avkrysningsboks"
                  "Select a task or checkbox"
                  "Scegli un’attività o una casella"
                  "Aufgabe oder Kontrollkästchen auswählen"])
    (saved ["Lagret %s" "Saved %s" "%s salvato" "%s gespeichert"])
    (save-failed ["%s har fortsatt ulagrede endringer" "%s still has unsaved changes"
                  "%s ha ancora modifiche non salvate" "%s hat noch ungespeicherte Änderungen"])
    (updated ["Oppdaterte %s. Trykk C-c C-s for å gjennomgå og lagre"
               "Updated %s. Press C-c C-s to review and save"
               "%s aggiornato. Premi C-c C-s per controllare e salvare"
               "%s aktualisiert. Mit C-c C-s prüfen und speichern"])
    (active ["Velg en aktiv forekomst for å fullføre oppgaven"
              "Select an active occurrence to complete the task"
              "Scegli un’occorrenza attiva per completare l’attività"
              "Zum Abschließen der Aufgabe einen aktiven Termin auswählen"])
    (select-task ["Velg en oppgave" "Select a task" "Scegli un’attività" "Aufgabe auswählen"])
    (status-prompt ["Status: " "Status: " "Stato: " "Status: "])
    (language ["Språk: " "Language: " "Lingua: " "Sprache: "])
    (custom-status ["Overskriften har en egendefinert Org-status"
                     "Heading has a custom Org status"
                     "La voce ha uno stato Org personalizzato"
                     "Überschrift hat einen eigenen Org-Status"])
    (change-status ["Status (tomt felt fjerner status): "
                     "Status (empty to remove): "
                     "Stato (vuoto per rimuoverlo): "
                     "Status (leer zum Entfernen): "])
    (single-line ["Bruk én linje" "Use one line" "Usa una sola riga" "Nur eine Zeile verwenden"])
    (manual-choice ["Manuell – du velger neste handling"
                     "Manual – choose the next action"
                     "Manuale – scegli la prossima azione"
                     "Manuell – nächste Aktion selbst wählen"])
    (parallel-choice ["Parallell – alle tilgjengelige oppgaver blir neste handlinger"
                       "Parallel – all available tasks are next actions"
                       "Parallela – tutte le attività disponibili sono prossime azioni"
                       "Parallel – alle verfügbaren Aufgaben sind nächste Aktionen"])
    (sequential-choice ["Sekvensiell – følg rekkefølgen i dokumentet"
                         "Sequential – follow document order"
                         "Sequenziale – segui l’ordine del documento"
                         "Sequenziell – Reihenfolge im Dokument befolgen"])
    (project-mode ["Prosjektmodus · " "Project mode · " "Modalità progetto · " "Projektmodus · "])
    (parallel ["Parallell" "Parallel" "Parallela" "Parallel"])
    (sequential ["Sekvensiell" "Sequential" "Sequenziale" "Sequenziell"])
    (manual ["Manuell" "Manual" "Manuale" "Manuell"])
    (unknown ["Ukjent" "Unknown" "Sconosciuta" "Unbekannt"])
    (make-project ["Gjør til prosjekt" "Make project" "Converti in progetto" "Zum Projekt machen"])
    (unproject ["Gjør om til vanlig oppføring"
                 "Convert to ordinary entry"
                 "Converti in voce normale"
                 "In normalen Eintrag umwandeln"])
    (earliest-prompt ["Tidligst (dato og ev. klokkeslett)"
                       "Earliest (date and optional time)"
                       "Non prima del (data e ora facoltativa)"
                       "Frühestens (Datum und optionale Uhrzeit)"])
    (one-time ["Tidligst har bare ett tidspunkt"
                "Earliest accepts a single time"
                "Indica una sola ora di inizio"
                "Nur eine Startzeit angeben"])
    (remove-first ["Fjern gjentakelsen før du legger til en ny planleggingsdato"
                    "Remove the recurrence before adding another planning date"
                    "Rimuovi la ripetizione prima di aggiungere un’altra data di pianificazione"
                    "Vor einem weiteren Planungsdatum die Wiederholung entfernen"])
    (remove-date ["Fjerne datoen og gjentakelsen? "
                   "Remove date and recurrence? "
                   "Rimuovere data e ripetizione? "
                   "Datum und Wiederholung entfernen? "])
    (abort ["Avbrutt" "Aborted" "Operazione annullata" "Abgebrochen"])
    (no-rule ["Kan ikke knytte regelen til én hendelse"
               "Cannot associate the rule with a single event"
               "Impossibile associare la regola a un solo evento"
               "Regel lässt sich keinem eindeutigen Termin zuordnen"])
    (waiting-prompt ["Venter på: " "Waiting for: " "In attesa di: " "Warten auf: "])
    (whole ["Bare hele overskrifter kan flyttes"
             "Only whole headings can be moved"
             "Puoi spostare solo voci intere"
             "Nur vollständige Einträge können verschoben werden"])
    (refile ["Flytt (Org refile)" "Org refile" "Sposta (Org refile)" "Verschieben (Org refile)"])
    (refile-prompt ["Flytt til: " "Refile to: " "Sposta in: " "Verschieben nach: "])
    (no-targets ["Fant ingen mål for flytting" "No refile targets"
                 "Nessuna destinazione disponibile" "Keine Ablageziele gefunden"])
    (no-projects ["Fant ingen prosjekter" "No projects found" "Nessun progetto trovato" "Keine Projekte gefunden"])
    (move-prompt ["Flytt til prosjekt: " "Move to project: " "Sposta nel progetto: " "In Projekt verschieben: "])
    (changed-project ["Prosjektet er endret" "Project changed" "Progetto modificato" "Projekt geändert"])
    (changed-heading ["Overskriften er endret" "Heading changed" "Voce modificata" "Überschrift geändert"])
    (moved-saved ["Flyttet til %s. Lagret %s" "Moved to %s. Saved %s"
                   "Spostato in %s. Salvato %s" "Nach %s verschoben. %s gespeichert"])
    (moved ["Flyttet til %s. Lagre endringene i %s"
             "Moved to %s. Save changes in %s"
             "Voce spostata in %s. Salva le modifiche in %s"
             "Nach %s verschoben. Änderungen in %s speichern"])
    (and [" og " " and " " e " " und "])
    (event-prompt ["Skjer: " "Event: " "Evento: " "Termin: "])
    (select-event ["Velg en hendelse" "Select an event" "Scegli un evento" "Termin auswählen"])
    (verify-event ["Kan ikke bekrefte hendelsen"
                    "Cannot verify event"
                    "Impossibile verificare l’evento"
                    "Termin lässt sich nicht bestätigen"])
    (duplicate ["Flere hendelser med samme tidspunkt"
                 "Multiple events at the same time"
                 "Più eventi alla stessa ora"
                 "Mehrere Termine zur gleichen Zeit"])
    (daily ["Hver dag" "Every day" "Ogni giorno" "Täglich"])
    (weekly ["Hver uke" "Every week" "Ogni settimana" "Wöchentlich"])
    (fortnight ["Annenhver uke" "Every other week" "Ogni due settimane" "Alle zwei Wochen"])
    (monthly ["Hver måned" "Every month" "Ogni mese" "Monatlich"])
    (yearly ["Hvert år" "Every year" "Ogni anno" "Jährlich"])
    (repeat-prompt ["Gjenta: " "Repeat: " "Ripeti: " "Wiederholen: "])
    (more ["Flere valg…" "More options…" "Altre opzioni…" "Weitere Optionen…"])
    (entry ["Oppføring" "Entry" "Voce" "Eintrag"])
    (status ["Status" "Status" "Stato" "Status"])
    (waiting-for ["Venter på" "Waiting for" "In attesa di" "Warten auf"])
    (tags ["Etiketter" "Tags" "Etichette" "Tags"])
    (priority ["Prioritet" "Priority" "Priorità" "Priorität"])
    (dates ["Datoer" "Dates" "Date" "Daten"])
    (remove-earliest ["Fjern tidligst" "Remove earliest date" "Rimuovi data minima" "Frühestes Datum entfernen"])
    (schedule ["Planlagt" "Scheduled" "Pianificato" "Geplant"])
    (remove-schedule ["Fjern planlagt dato" "Remove scheduled date" "Rimuovi data pianificata" "Geplantes Datum entfernen"])
    (due ["Frist" "Deadline" "Scadenza" "Frist"])
    (remove-due ["Fjern frist" "Remove deadline" "Rimuovi scadenza" "Frist entfernen"])
    (event ["Skjer" "Event" "Evento" "Termin"])
    (insert ["Sett inn ved punkt" "Insert at point" "Inserisci al cursore" "Am Cursor einfügen"])
    (recurrence ["Gjentakelse" "Recurrence" "Ripetizione" "Wiederholung"])
    (change-repeat ["Endre gjentakelse" "Change recurrence" "Modifica ripetizione" "Wiederholung ändern"])
    (repeat ["Gjenta" "Repeat" "Ripeti" "Wiederholen"])
    (remove-repeat ["Fjern gjentakelse" "Remove recurrence" "Rimuovi ripetizione" "Wiederholung entfernen"])
    (through ["Til og med " "Through " "Fino al " "Bis einschließlich "])
    (until ["Gjenta til og med" "Repeat through" "Ripeti fino al" "Wiederholen bis einschließlich"])
    (remove-end ["Fjern sluttdato" "Remove end date" "Rimuovi data finale" "Enddatum entfernen"])
    (keep ["Behold rytmen" "Keep cadence" "Mantieni il ritmo" "Rhythmus beibehalten"])
    (skip ["Hopp over passerte datoer" "Skip past dates" "Salta date passate" "Vergangene Termine überspringen"])
    (hide-years ["Skjul antall år" "Hide elapsed years" "Nascondi anni trascorsi" "Vergangene Jahre ausblenden"])
    (show-years ["Vis antall år" "Show elapsed years" "Mostra anni trascorsi" "Vergangene Jahre anzeigen"])
    (note ["Notat til forekomst" "Occurrence note" "Nota per l’occorrenza" "Notiz zu diesem Termin"])
    (edit-occurrence ["Endre forekomst" "Edit occurrence" "Modifica occorrenza" "Diesen Termin ändern"])
    (location ["Plassering" "Location" "Posizione" "Ablage"])
    (finish ["Fullfør og flytt til prosjekt"
              "Finish and move to project"
              "Concludi e sposta nel progetto"
              "Abschließen und in Projekt verschieben"])
    (move ["Flytt til prosjekt" "Move to project" "Sposta nel progetto" "In Projekt verschieben"])
    (return ["Tilbake" "Back" "Indietro" "Zurück"])
    (close ["Lukk menyen" "Close menu" "Chiudi menu" "Menü schließen"])
    (agenda ["Tilbake til agendaen" "Back to agenda" "Torna all’agenda" "Zurück zur Agenda"])
    (continue ["Fortsett å skrive" "Continue writing" "Continua a scrivere" "Weiterschreiben"])
    (select-heading ["Velg en Org-overskrift" "Select an Org heading" "Scegli una voce Org" "Org-Überschrift auswählen"]))
  "Agenda text in Norwegian, English, Italian and German order.")

(defun mediant--localized (values)
  "Select the current language from VALUES."
  (aref values (pcase mediant-language ('en 1) ('it 2) ('de 3) (_ 0))))

(defun mediant--text (key)
  "Return the localized label for KEY."
  (mediant--localized (cadr (assq key mediant--translations))))

(defun mediant--choices (pairs)
  "Translate the labels in PAIRS while retaining their underlying values."
  (mapcar (lambda (pair) (cons (mediant--text (car pair)) (cdr pair))) pairs))

(defconst mediant--weekdays
  [["Søndag" "Mandag" "Tirsdag" "Onsdag" "Torsdag" "Fredag" "Lørdag"]
   ["Sunday" "Monday" "Tuesday" "Wednesday" "Thursday" "Friday" "Saturday"]
   ["Domenica" "Lunedì" "Martedì" "Mercoledì" "Giovedì" "Venerdì" "Sabato"]
   ["Sonntag" "Montag" "Dienstag" "Mittwoch" "Donnerstag" "Freitag" "Samstag"]])

(defconst mediant--months
  [["januar" "februar" "mars" "april" "mai" "juni" "juli" "august" "september" "oktober" "november" "desember"]
   ["January" "February" "March" "April" "May" "June" "July" "August" "September" "October" "November" "December"]
   ["gennaio" "febbraio" "marzo" "aprile" "maggio" "giugno" "luglio" "agosto" "settembre" "ottobre" "novembre" "dicembre"]
   ["Januar" "Februar" "März" "April" "Mai" "Juni" "Juli" "August" "September" "Oktober" "November" "Dezember"]])

(defconst mediant--short-months
  [["jan." "feb." "mars" "apr." "mai" "juni" "juli" "aug." "sep." "okt." "nov." "des."]
   ["Jan" "Feb" "Mar" "Apr" "May" "Jun" "Jul" "Aug" "Sep" "Oct" "Nov" "Dec"]
   ["gen" "feb" "mar" "apr" "mag" "giu" "lug" "ago" "set" "ott" "nov" "dic"]
   ["Jan." "Feb." "März" "Apr." "Mai" "Juni" "Juli" "Aug." "Sept." "Okt." "Nov." "Dez."]])

(defun mediant--date-label (parts show-year &optional short)
  "Format Gregorian PARTS with optional SHOW-YEAR and SHORT month."
  (let ((months (mediant--localized (if short mediant--short-months mediant--months))))
    (concat (format (mediant--text 'date) (cadr parts) (aref months (1- (car parts))))
            (when show-year (format " %d" (nth 2 parts))))))

(defconst mediant--mode-help
  ["Vis dager og oppgaver fra Org-filer.
Trykk I for å åpne eller lukke innboksen.
Bruk a for å skrive i innboksen, deretter C-c m for Mediant-menyen.
Trykk e eller C-c m for å redigere raden direkte fra agendaen.
Bruk n og p for å gå én linje ned eller opp, N og P for å bla én periode.
Trykk t for å gå til i dag og m for å velge 7 eller 30 dager.
Søk med / i titler, prosjektnavn og etiketter.  Bruk f for å filtrere
på status, prioritet og etiketter.  Trykk x for å fjerne alle filtre.

W slår av eller på gruppering av Venter etter navn.
M slår av eller på gruppering av Muligheter etter etikett.
TAB folder inn eller ut dager, lister og grupper.  Søk viser treff
i sammenfoldede lister.  Bruk b for beskrivelse og c for sjekkliste.
Trykk w for å vise kilden eller RET for å gå til den.
d krysser av, fullfører eller gjenåpner en oppgave.  Bruk s for å endre
status uten å flytte datoer.  Filer uten ulagrede endringer lagres
automatisk. Bruk C-c C-s for resten og angre i kildebufferen.

Bruk h for tomme dager, D for avsluttede og utelatte oppføringer,
u for plassering av frister, i for tidslinjen og # for etiketter.
L bytter språk."
   "Browse days and tasks from Org files.  L changes the language.
Press I to open or close the inbox.
Use a to capture in the inbox, then C-c m for the menu.  Use e or C-c m
to edit an agenda row.  Use n and p to move down or up one line, N and P to
move by one period.  Use t for today and m to switch between 7 and 30 days.
Use v to browse stored dates.
Search titles, projects and tags with /, filter with f and clear with x.

W groups waiting tasks by name and M groups Someday/Maybe by tag.
TAB folds days, lists and groups.  Search reveals folded matches.
Use b for descriptions, c for checklists, w for the source and RET to visit.
d toggles completion.  Use s to set status without advancing dates.
Clean files save automatically. Use C-c C-s for pending edits.
Undo in the source buffer.

Use h for empty days, D for completed and skipped entries, u for deadline
placement, i for the timeline and # for tags."
   "Consulta giorni e attività dai file Org.  L cambia lingua.
Premi I per aprire o chiudere la posta in arrivo.
Usa a per scrivere nella posta in arrivo, poi C-c m per il menu.
Usa e o C-c m per modificare una riga.  Usa n e p per scendere o salire
di una riga e N e P per cambiare periodo.  Torna a oggi
con t e passa da 7 a 30 giorni con m.  Usa v per le date salvate.
Cerca titoli, progetti ed etichette con /, filtra con f e azzera con x.

W raggruppa le attività in attesa per nome e M le possibilità per etichetta.
TAB apre e chiude giorni, elenchi e gruppi.  La ricerca mostra anche le
voci nascoste.  Usa b per la descrizione, c per la lista di controllo,
w per mostrare l’origine e RET per aprirla.  d cambia il completamento.
Usa s per cambiare stato senza spostare le date.  I file senza modifiche
pendenti si salvano automaticamente. Usa C-c C-s per le altre modifiche
e annulla le modifiche nel buffer di origine.

Usa h per i giorni vuoti, D per le voci completate e saltate, u per la
posizione delle scadenze, i per la linea temporale e # per le etichette."
   "Tage und Aufgaben aus Org-Dateien anzeigen.  L wechselt die Sprache.
Mit I den Eingang öffnen oder schließen.
Mit a im Eingang erfassen, dann mit C-c m das Menü öffnen.  Mit e oder
C-c m eine Zeile bearbeiten.  Mit n und p eine Zeile nach unten oder oben
gehen, mit N und P den Zeitraum wechseln.  Mit t zu heute springen
und mit m zwischen 7 und 30 Tagen wechseln.  v zeigt gespeicherte Daten.
Mit / Titel, Projekte und Tags suchen, mit f filtern und mit x zurücksetzen.

W gruppiert wartende Aufgaben nach Namen, M Möglichkeiten nach Tags.
TAB klappt Tage, Listen und Gruppen auf und zu.  Die Suche zeigt auch
eingeklappte Treffer.  b zeigt die Beschreibung, c die Checkliste und
w die Quelle.  RET öffnet die Quelle.  d schließt Aufgaben ab oder
öffnet sie erneut.  Mit s den Status ändern, ohne Termine zu verschieben.
Dateien ohne offene Änderungen werden automatisch gespeichert.
Mit C-c C-s den Rest speichern und im Quellpuffer rückgängig machen.

Mit h leere Tage, D abgeschlossene und übersprungene Einträge, i die
Zeitleiste und # Tags umschalten.  u ändert die Anzeige der Fristen."])

(provide 'mediant-i18n)
;;; mediant-i18n.el ends here
