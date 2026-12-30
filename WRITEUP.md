# Frame Studio · Product engineering write-up

[Watch the demo (3:27)](https://drive.google.com/file/d/1fGpH7XVzD-m3Uf2O8QWrOhVjdwxWnPpg/view?usp=drive_link) · [Open the studio](https://frame-mbms.onrender.com) · [Validation record](VALIDATION.md)

“Keep the bottle and the lighting. Change only the background.” A designer can give that direction in one sentence. The difficult part is making sure the next edit starts from the right image. I built Frame around that second request.

## Version 1 · Image creation and refinement

- **Create in conversation.** The fal Agent SDK receives the prompt, up to four references and the previous response ID for follow-ups. Frame streams progress, questions and artwork into the thread.
- **Keep the brief with the work.** Each campaign has a reference and **Keep** and **Change** instructions. A request preserves the brief as it stood when sent.
- **Refine and compare.** Choose **Refine** to put one image into an editable draft. **Compare with source** shows the result beside its parent. Approve a selection, add a reason and export eligible images together.
- **Recover interrupted work.** Frame saves a request before sending it. If the connection drops, a submission receipt can identify accepted work so the studio can check the same task.

## Version 2 · Priorities

1. **Cross-device history and durable media.** A lost browser profile or expired image link can break a campaign’s history. Server receipts alone cannot restore the work.
2. **Usage reporting and budgets.** Let workspace owners see costs and set spending limits before inviting more people.
3. **Video creation and editing.** Extend the same review workflow to motion once approved video models are available. All six approved endpoints currently cover images.

## Why I chose this scope

I prioritized selecting, revising and judging one image before adding more media types. A shared reviewer login protects the hosted workspace. Keeping campaigns in the browser made the first version simpler, while durable receipts address the separate risk of submitting paid work twice.

## What the hosted test taught me

In one conversation, FLUX Schnell created an amber perfume bottle on pale sandstone. I selected that result and asked for a sage background. Nano Banana 2.1 Edit kept the composition close, but the comparison also exposed unwanted lettering on the bottle. I would keep the color direction and correct the label before publication.

An earlier run produced an image alongside two rejected model attempts. That is why Frame shows individual operation outcomes. Only Direct Model enforces the six-model list. A successful Agent edit cannot guarantee future routing.
