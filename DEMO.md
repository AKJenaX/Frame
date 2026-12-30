# Frame Studio · Demo guide

[Watch on Google Drive (3:27)](https://drive.google.com/file/d/1fGpH7XVzD-m3Uf2O8QWrOhVjdwxWnPpg/view?usp=drive_link) · [Download MP4](docs/demo/frame-studio.mp4?raw=true) · [English captions](docs/demo/frame-studio.srt)

## What the video shows

| Start | Walkthrough |
| --- | --- |
| 0:00 | A fragrance designer wants two backgrounds for the same product shot. |
| 0:23 | Reviewer login, inspiration prompts and the difference between uploading a file and attaching a link. |
| 1:14 | How React, Express and the fal Agent SDK handle the request. |
| 1:27 | Two saved results from the deployed studio. The original and edit are real. The shorter edit draft was recreated to illustrate the controls. |
| 2:18 | An illustrative Alpine Pavilion campaign shows reusable briefs and approval notes. |
| 2:50 | How Frame can recover a request after a connection drops. |
| 3:09 | Why the image workflow came first and what is planned for Version 2. |

The recording uses saved results from one Creative Agent conversation. Compare the cap, the sandstone edge and the bottle label. The background changed from ivory to sage, but the label still needs correction. See the [validation record](VALIDATION.md) for the two reported models and the limits of this test.

## Explore without spending credits

1. Open the [hosted studio](https://frame-mbms.onrender.com) and sign in with the reviewer credentials supplied privately. Alternatively, follow the [local setup](README.md#run-locally) in a fresh browser profile with `FRAME_EXECUTION=none` and no `FAL_KEY`.
2. Open **Sample conversation**. Inspect the bundled amber bottle illustration and close the preview.
3. Choose **Try this prompt**. Edit the text and leave the draft unsent. Avoid pressing Enter in the composer, selecting files or using provider task controls. A local file can upload as soon as you select it.
4. Log out on the hosted site when finished.

The built-in sample uses its own artwork. The recorded perfume conversation lives in the browser that created it, and Alpine Pavilion is a local documentation example. Neither appears automatically in a new reviewer’s history.
