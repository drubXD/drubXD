# CORTEX X | First session

**Double-click Launch CORTEX X on your Desktop.** Wait for your browser to open. You can also [open the running lab](http://127.0.0.1:8746/). The **Simulation** label means the signals are computer-generated. Nothing from a headset has been captured at this point.

Use **Workspace** at the top of any page to switch tools. On a narrow screen, use the menu at the upper right.

## Try a recording without a headset

1. Select **Explore simulation**. The four lines in [Live EEG](http://127.0.0.1:8746/#live) are filtered voltages. The vertical range control changes how tall they look.
2. Press **Record**. Wait at least five seconds. Select an event, then press **Mark**. The marker will appear in the CSV.
3. Try **Spectrogram**. Time runs from left to right. The newest data appears at the right edge. Brighter areas indicate more power at the corresponding frequencies. **Pause plot** freezes only the display.
4. Choose **Stop & save**. Open [Research](http://127.0.0.1:8746/#research), select the session and choose **Export CSV** if you want a copy. The file contains raw channel samples, elapsed seconds and event labels.
5. Open [Brain view](http://127.0.0.1:8746/#brain). Drag to rotate, or focus the surface and use the arrow keys. Choose a sensor to see its measurements. The anatomy is a reference template. Ring size follows signal amplitude at approximate sensor locations.

## Connect your Muse 2

Start from [Connect Muse 2](http://127.0.0.1:8746/#connect). Finish any recording or calibration trial first.

1. **Power** — Charge the band with its supplied cable and a 5 V USB charger. Unplug it. Press the small button beside the charging port once. Look for moving blue lights.
2. **Fit** — Place the strip halfway between your eyebrows and hairline. Seat the rubber contacts behind your ears. Move hair away and adjust both arms evenly. The band should feel snug and comfortable.
3. **Bluetooth** — Open Windows **Settings → Bluetooth & devices** and turn on Bluetooth. Close the Muse app on your phone and any other headset software. Return to CORTEX X. Pairing through the Windows device list is unnecessary.
4. **Discover** — Place the band close to the PC. Select **Scan for Muse 2**. Wait about six seconds. Choose your band and press **Connect**. If Windows asks for Bluetooth access, approve the request for this connection. Nearby Muse models can have similar names.
5. **Verify** — Wait for **Muse 2** as the signal source and four changing readings. TP9 and TP10 are behind the left and right ears. AF7 and AF8 are on the left and right forehead. If the source still says **Simulation**, you are seeing generated data.
6. **Record** — Sit still, relax your jaw and record about 20 seconds. Stop and save. Check that Research lists **Muse 2** as the source. Then begin calibration.

**If the scan is empty** — Confirm the band is unplugged and switched on. Close other Muse apps, including those on nearby phones. Restart the headset and scan again. If needed, turn Windows Bluetooth off for 30 seconds and re-enable it. This temporarily disconnects other Bluetooth accessories. See the [Muse 2 starter guide](https://choosemuse.com/pages/starter-guide-muse-2) and [manufacturer troubleshooting](https://choosemuse.com/pages/contact).

**If a reading is flat or noisy** — Check the sensor named on the screen. Clear hair, keep contact areas clean and dry, adjust both sides and sit still. The app uses an amplitude check. A stable reading cannot prove good electrical contact or exclude artifacts.

**If the connection drops** — After three seconds without a complete frame the app closes the recording as interrupted. Check Research and reconnect. The app never fills headset gaps with synthetic EEG.

## Train and test your personal model

Allow about seven minutes plus a short break. CORTEX X trains three classifiers automatically. You only need to follow the voice.

1. Close the Muse phone app. Fit and switch on your Muse 2. If you use glasses, keep them in the same position for training and testing. [Connect Muse 2](http://127.0.0.1:8746/#connect) and confirm **Muse 2** at the top of the screen. Simulation uses generated data and has its own separate profile.
2. Open [Calibration Studio](http://127.0.0.1:8746/#calibration) and choose **Test voice**. Wait for clear audio and four stable channels. Sit comfortably with your jaw relaxed. Keep the band in place.
3. Choose **Start guided calibration** once. Follow 16 cues over about four to five minutes. On “eyes open,” look softly at the center dot and blink naturally. On “eyes closed,” gently close both eyes without squeezing. Keep each position until the next instruction. Sometimes the same cue repeats.
4. Each round ignores two seconds of settling and collects six clean two-second windows. Noise can extend the round. If you need a rest, choose **Pause session** and resume later with the same setup. Completed rounds are saved locally. Closing the browser alone does not pause the server.
5. After the spoken break, open your eyes. The app has collected 192 seconds of clean training data and compared three models. Choose **Start fresh test** for eight new rounds, about two minutes. Follow the same instructions. Keep your eyes open after the completion message.
6. Review **Results ready**. Training cross-validation selects a candidate before testing. The test measures balanced accuracy on all clean windows before smoothing. Coverage measures how many of those windows get a decision after smoothing. Compare both columns. Choosing a different model based on this result calls for another fresh test to assess it independently.
7. After reconnecting the headset, open [Machine learning](http://127.0.0.1:8746/#models). **Active model** shows whether your current model comes from quick or guided calibration. Use **Guided model** under the comparison to choose any eligible model and click **Use**. Changing the dropdown alone only previews your selection. A named backup lets you restore the previous profile. Switching between saved guided models does not require new training.

### Movement calibration

With guided Relative power active, open [Calibration](http://127.0.0.1:8746/#calibration). Choose **Movement calibration** if the standard session appears. Test the speakers, then keep the tab visible. Starting saves an independent copy of Relative power. The previous guided results and backup remain available. Training does not activate a model.

1. Follow 16 spoken rounds. Focus on the single dot, silently read the passage, alternate between the two dots about once a second, or close both eyes until the next cue. Blink normally. Completed rounds save locally. A noisy training round can repeat. Pause if you miss a cue.
2. Take a break, then choose **Start fresh test**. The eight new rounds include two of each activity. All models use the same samples, with a fresh history each round. Fresh tests also score Hybrid 50/50 by averaging the Relative power and Ear alpha scores from the saved guided profile before applying the same movement checks and smoothing as Relative power. The hybrid is for comparison only. If you miss a test cue, repeat the test before interpreting the scores.
3. Review the table. Compare false closures during open activities, errors during real closure and withheld calls. Each round contributes five checks spaced two seconds apart. Relative power and Hybrid 50/50 pause for possible eye movement. Movement aware can use those readings for open predictions only. Other signal checks apply to both. Raw balanced accuracy uses the shared usable windows before these decision rules. The test compares both model and decision rules. These brief repeated observations are exploratory.
4. Switching is optional. If eligible, click **Use Movement aware** and confirm. **Restore Relative power** returns to the original profile. Choose **Standard calibration** to see the previous three-model session.

### Offline ear alpha review

After a complete movement calibration, run `python -m research.ear_alpha --report "$env:LOCALAPPDATA\CORTEX-X\reports\reading-and-ear-alpha.html"` from the project using its Python environment. The command reads the default local SQLite database in read-only mode. Use `--database` to select a different snapshot. Keep the report private. It includes per-window model scores.

The review fits Relative power and Ear alpha on the saved earlier guided profile only. It compares their raw scores and an equal average on later movement windows. The report shows both the full set and the subset left after reconstructing the eye movement screen. Its cutoff slider changes only the report. The earlier guided check holds out four consecutive rounds at a time. The separate live comparison contains labels and calls, so a new model cannot reproduce its exact half-second history offline. The review never activates a model.

### Reading the live display

**Latest 2 s** and **Smoothed** are estimates for closed eyes. A lower value favors open eyes. **Warming up** means the model needs more recent clean data. **Leaning open** is tentative and cannot trigger a control. **Closed** requires three consecutive clean scores favoring closure and a strong recent average. **Changing** means recent estimates disagree. **Uncertain** means the evidence is weak. **Signal paused** clears old scores. **Possible eye movement** means the app detected a rapid voltage change across the forehead sensors or between the forehead and ears. Hold your gaze steady for a few seconds to let the scores recover. The headset estimates eye state from EEG and cannot verify eyelid position. The filter can miss small movements and can pause during real closure.

Expand **Recent decisions** to see why the app withheld a call over up to 30 seconds. Counts describe overlapping updates, not independent trials. During a fresh guided test, every model sees the same clean windows. Each cue starts a new smoothing history.

The original four-trial workflow is available under **Quick calibration** for short demonstrations. Its scores are based on only ten test windows.

## Try live scores

1. Open [Communication](http://127.0.0.1:8746/#communication). Select the letter group that contains your next character. Keep narrowing it until a character appears. For hands-free spelling, start with your eyes open. Every five seconds, open eyes advance the highlight and closed eyes select the highlighted group. Hold until the three-note chime, then reopen your eyes before choosing again. Uncertain readings keep the highlight in place. In simulation you can set the pattern to Eyes open or Eyes closed. Text stays on the page and clears when you leave.
2. In [Robotics](http://127.0.0.1:8746/#robotics), drive the rover with the buttons. Start hands-free drive for one step every five seconds. Open moves forward with a rising chime and closed turns left with a falling chime. A low tone means no action. Switch to **Robot arm** to select a target or adjust the sliders. Both exercises stay inside the browser.

Press **Start** or **Space** on either page. **Esc** pauses. Manual input and leaving the page stop automatic control. Each five-second interval counts up to ten new scores. A closed-eye score above 50% votes closed, below 50% votes open. Ties at 50% and rejected windows abstain. A strict majority of at least three usable votes controls the action. A split vote or insufficient data skips the step. The speller waits for two consecutive open votes after a selection. The live prediction display still uses stricter smoothing, so it can say **Uncertain** during a valid vote. This does not start a recording. Assisted controls require at least 70% balanced accuracy on the small test set. These are experimental interface thresholds. A single short test is insufficient to establish reliability. Eye movements and muscle activity can drive the classifier. Simulated results say nothing about your own EEG.

The [lab assistant](http://127.0.0.1:8746/#assistant) matches questions to a small local guide and uses current readings. Try “Which band is strongest?” It cannot run commands, change settings, message anyone or diagnose a condition.

## Stop, storage and privacy

**Double-click Stop CORTEX X on the Desktop** to close the server and release Bluetooth. Closing the tab alone leaves acquisition and any active recording running. A stopped tab shows a waiting message. Launch again to resume.

- Project and Git history live in the **CORTEX-X** folder on your OneDrive Desktop.
- The app keeps its SQLite database and logs in `%LOCALAPPDATA%\CORTEX-X\data`, outside that folder. Simulation and Muse use separate calibration profiles. All Muse wearers on this Windows account share the same Muse profile. Recalibrate when the wearer changes.
- The app does not encrypt its SQLite file or authenticate other processes on this PC. Use a trusted Windows account. Keep personal recordings private. Exported CSV files follow browser download settings and may be synced.
- The application is for learning and exploratory research. It cannot read thoughts, localize activity in brain tissue, establish medical findings or safely control real machinery.
