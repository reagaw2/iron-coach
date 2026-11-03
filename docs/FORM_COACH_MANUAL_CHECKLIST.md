# Form Coach – manual test checklist

Run on: iPhone Safari, Android Chrome, laptop webcam. Use the deployed HTTPS URL in a normal tab (not the editor preview).
First run `npm test` and confirm all unit tests pass (they were written but NOT executed by the AI that wrote them).

## Camera lifecycle (camera indicator light must go OFF each time)
- [ ] Allow permission → preview appears. Deny permission → clear message, no crash.
- [ ] Start camera, then tap **Cancel** while "Loading model" shows → light off.
- [ ] Preview → **Back to setup** → light off.
- [ ] Running set → **End set** → light off, report shown.
- [ ] Running set → **Pain / STOP** → light off, pain notice shown.
- [ ] Running set → switch to another app / lock the phone → camera stops, set ended, toast shown.
- [ ] Running set → close the tab → light off.
- [ ] Start camera, close the workout dialog during loading → light off.
- [ ] Unplug webcam / revoke permission mid-set → set ends with a message, no frozen screen.
- [ ] Open DevTools → Performance/Task manager: after ending a set CPU use drops to idle (loop stopped).

## Dialog guard (workout page)
- [ ] During a running set: tap outside the dialog, press Esc, tap X → "Discard this set?" appears each time; **Keep recording** continues the set.
- [ ] **Discard set** closes dialog and stops the camera.
- [ ] Outside a running set (setup / preview / report) the dialog closes without a prompt.
- [ ] On /form-check, "All exercises" during a running set asks for confirmation.

## Tracking gaps
- [ ] Mid-rep, cover the camera/step out of frame for ~1 s → "Tracking was interrupted" message, rep NOT counted, count unchanged.
- [ ] Return to the start position → counting resumes with the next full rep.
- [ ] Cover for ~0.2 s mid-rep → rep still counted.

## Confidence
- [ ] Dim the room / stand too far away → "Reposition the camera" message; report says technique assessment inconclusive and shows no "Worth checking" items.
- [ ] Good light, full body in frame → no reposition message.

## Per exercise (squat, push-up, curl, lateral raise, press, lunge), recommended view
- [ ] 10 clean reps counted by a helper: record app count (target ±1).
- [ ] 5 half-range reps: not counted.
- [ ] Deliberate faults (fast drop, swing, lean, uneven arms): note which suggestions appear / are missed.
- [ ] Clean reps: note any suggestions that appear anyway (false positives).
- [ ] Camera instructions and "What this view can't tell you" are understandable and accurate for your setup.
- [ ] Note FPS shown in the HUD, phone temperature and battery % over a 3-minute set.

## Reports / RLS
- [ ] Save report → row appears in `form_reports` for your user only.
- [ ] Second account cannot see it.
