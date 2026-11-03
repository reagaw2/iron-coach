# Form Coach – Testing & Validation Report

Evidence levels used below:
- **L1** Implemented in code (type-checks)
- **L2** Verified working in a real browser
- **L3** Tested with real exercise movement/video
- **L4** Accuracy independently validated (vs. coach / motion capture)

**Honest summary: everything is L1. Only the database layer reached L2-style verification (via SQL). Nothing is L3 or L4. The AI environment used to write this has no camera, phone or exercise footage, so items 2–8 and 10 need you to run the checklist below.**

## Status per requested item

| # | Item | L1 | L2 | L3 | L4 | Notes |
|---|------|----|----|----|----|-------|
| 1 | Camera permission, mobile + desktop, HTTPS | yes | **not tested** | – | – | getUserMedia with denial/not-found messages. iOS Safari needs HTTPS + user gesture (we start on a tap: OK in theory). Preview iframe may block camera unless `allow="camera"`; test in a new tab on the deployed HTTPS URL. |
| 2 | MediaPipe loads, detects real body | yes | **not tested** | – | – | Wasm from jsDelivr, model from storage.googleapis.com. Needs internet; no offline fallback; no pinned model hash. GPU→CPU fallback untested. |
| 3 | Six exercises with real camera | yes | no | **no** | no | All thresholds are first-guess values. |
| 4 | Rep count, partials, phases, warnings | yes | no | **no** | no | State machine reviewed by reading only. No unit tests exist. |
| 5 | Camera instructions sufficient | text only | no | no | – | Unknown until a real user tries them. |
| 6 | Front/back camera switching | partial | no | no | – | **Limitation:** facing mode is chosen on the setup screen only. There is no switch during a live session (I removed a disabled button for this). Rear-camera selection may also pick the wrong lens on multi-camera phones. |
| 7 | FPS, heat, battery | no | **not tested** | – | – | FPS is displayed in the HUD, so you can read it. No heat/battery measurement is possible in a browser except `navigator.getBattery` (not on iOS). |
| 8 | Camera stops when session ends | yes | **not tested** | – | – | Stops on End set, STOP, Back to setup and unmount (tracks stopped, rAF cancelled). **Bug fixed this turn:** closing the dialog during model load left the loop running on a dead stream. |
| 9 | Reports save, RLS | yes | **verified via SQL** | – | – | See below. |
| 10 | False positives/negatives | analysed by reading | – | – | – | See below. |

## 9. Database (verified by query)
- RLS enabled; SELECT/INSERT/DELETE policies all `auth.uid() = user_id`, role `authenticated`. No UPDATE policy (reports are immutable – intended).
- Found and **fixed**: `anon` held full table grants (harmless because RLS has no anon policy, but unnecessary). Revoked all anon grants and TRUNCATE/REFERENCES/TRIGGER from authenticated.
- **Not tested:** an actual insert from the UI, and a cross-user read attempt with two real accounts. The insert code path (`SetReportView.save`) has never run.
- Report JSON is user-generated client-side, so a user can store false data in their own rows. Acceptable (own data only), but never treat it as trusted.

## Bugs found by code review
1. **Fixed:** camera/loop leak when closing during model load (above).
2. **Lunge cannot tell front leg from back leg** – uses the more-bent knee. In a split squat the rear knee can be the more bent one. Trunk/depth feedback still valid; leg-specific claims impossible.
3. **No in-session camera switch** (see #6).
4. **Camera facing choice is also applied to mirroring.** The rear camera is not mirrored; front is. Overlay mirroring logic matches CSS flip but is unverified on devices where the video is already mirrored by the browser.
5. **`object-contain` video inside a fixed 3:4 box**: landscape streams (desktop webcams) leave letterbox bars; the canvas uses the same sizing so alignment should hold, but is unverified.
6. **Dialog on workout page** can be dismissed by tapping outside during a set, which ends tracking and discards the set silently. Recommend blocking outside-click while a set is running.
7. **Timestamps** use `performance.now()` – fine – but background-tab throttling will produce long gaps; a gap isn't treated as a lost-tracking event, so a rep spanning a tab switch could be mis-timed.
8. **Voice cues** use browser speech synthesis; can be silenced by iOS silent mode; untested.
9. **No automated tests.** The analyzer is pure TypeScript and could be unit-tested with recorded landmark JSON – currently the biggest validation gap.

## Accuracy concerns (all unvalidated)
Measured (more trustworthy, still unverified): joint angles, rep timing, range of motion.
Inferred (less trustworthy): everything marked "inferred" in the app.

- **Squat:** knee-valgus from the 2D knee/ankle gap ratio will false-positive with wide-stance or toes-out squats and with camera not square-on. Depth thresholds ignore limb proportions and mobility.
- **Push-up:** hip sag/pike from 2D lines depends on perfect side-on camera; floor-level cameras distort. Hands/wrists are often occluded or lost near the floor → many "inconclusive" results expected. Likely the least reliable exercise.
- **Curl:** swing detection uses torso-lean range; a small camera tilt or normal breathing can look like momentum (false positive); real hip drive with a still torso is missed (false negative). Elbows hidden behind the torso in side view lower confidence.
- **Lateral raise:** shoulder angle is 3D-world based but front view foreshortens arm elevation; "shrug" threshold is a guess; dumbbells held in the hands may confuse wrist landmarks.
- **Shoulder press:** wrists leave the frame overhead if headroom is short → lost tracking at the top, which is exactly where lockout is judged (false "no lockout" or missed reps). Seated variants hide hips → hip-based momentum check unusable.
- **Lunge:** see bug 2. Walking lunges leave the frame.
- **General:** MediaPipe lite model is the fastest, not the most accurate. Loose clothing, poor light, multiple people, mirrors in the background, and low-resolution webcams all degrade it. The model's "visibility" is a confidence estimate from the model, not ground truth, and landmarks can be confidently wrong when a limb is occluded.
- **Not measurable at all from video:** load, joint stress, pain, bar path of a held weight, spine curvature (back rounding), foot pressure. The app doesn't claim these, and must not.

## Exercises where the camera should not be trusted for technique
- Push-ups (floor-level, occlusion) – treat as rep counter + rough depth only.
- Anything done seated or with hips hidden (momentum checks).
- Knee-valgus and shrug flags – treat as prompts to look at yourself, not findings.

## Recommended fixes, in priority order
1. **Run the validation protocol (below)** before telling anyone the feedback is reliable.
2. Add unit tests for the analyzer using recorded landmark sequences (export from the app in a debug mode, with consent).
3. Block dialog dismissal while a set is running; confirm before discarding.
4. Add in-session camera flip (stop stream, re-request with the other facing mode, keep analyzer state reset).
5. Self-host the wasm and model files in `public/` to remove CDN dependency and allow offline use.
6. Handle frame gaps (>500 ms) as tracking loss, so the rep is discarded rather than mis-timed.
7. Downgrade or hide "inferred" flags until validated; show them as "worth checking" not warnings.
8. Calibrate thresholds from data, not guesses; consider a per-user calibration rep.
9. Gate low-confidence sets harder: if mean confidence <0.6, hide technique findings entirely (currently done per rep, not per set).

## Validation protocol (what you need to do)
Device matrix: one iPhone (Safari), one Android (Chrome), one laptop webcam. Use the deployed HTTPS URL in a regular tab.

For each of the 6 exercises, each device, each recommended view:
1. Permission: allow, then deny (reset in browser settings) – confirm the messages are clear. Confirm the camera light goes OFF after End set, STOP, Back to setup, closing the dialog and navigating away.
2. Do **10 clean reps**, counted by a person watching. Record: app count vs true count. Target: exact or ±1.
3. Do 5 reps with **deliberately half range** – should show as partial or "shallow", not counted as full.
4. Do 5 reps with **deliberate faults** (fast drop, swinging, hips sagging, knees caving, uneven arms) – note which are flagged (false negatives) and which flags appear on clean reps (false positives).
5. Cover a joint / step out of frame – expect "Reposition the camera…" and no phantom reps.
6. Run a 3-minute set; read FPS in the HUD, note phone temperature and battery % before/after.
7. Save a report; confirm it appears in Supabase for your user; sign in with a second account and confirm you can't see it.
8. Have a qualified coach review video of the same sets and compare with the app's findings. **Only this step gets anything to L4.**

Record results as: exercise · device · true reps · counted reps · missed faults · false flags · FPS. Send me the table and I'll adjust thresholds from real numbers.
