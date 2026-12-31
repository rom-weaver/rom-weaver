# Your first patch in the browser

Patch a tiny, free community-made (homebrew) test ROM in your browser, then check the result. You need no install, no account, and no files of your own.

<!-- START doctoc -->
## Table of contents

- [What you are about to do](#what-you-are-about-to-do)
- [Step 1: load the practice files](#step-1-load-the-practice-files)
- [Step 2: look at what you added](#step-2-look-at-what-you-added)
- [Step 3: apply the patches](#step-3-apply-the-patches)
- [Step 4: check that you got the right bytes](#step-4-check-that-you-got-the-right-bytes)
- [If something looked different](#if-something-looked-different)
- [What you learned](#what-you-learned)
- [Try next (optional)](#try-next-optional)
- [Next](#next)

<!-- END doctoc -->

## What you are about to do

A patch is a small file that describes changes to one exact version of a game. rom-weaver combines your game file and the patch into a new file, and leaves your original untouched.

That is all you need to know to start. [How patching works](../explanation/how-patching-works.md) explains the rest once you have seen it happen.

<a id="step-1-open-the-guide-and-add-the-practice-files"></a>

## Step 1: load the practice files

1. Open [guided Apply](https://rom-weaver.com/apply-rom-patches?guide=apply).
2. Choose **Continue** without adding anything.
3. Choose **Continue** again.

The tiny homebrew NES ROM (`hello-world.nes`) and two patches appear on the page, and the guide moves to its next tip. Nothing is uploaded, and no commercial game data is involved.

**To add them by hand instead,** choose **Download first-weave.zip** on the guide card. A **weave** is a single file that bundles patches and settings together. Drop `first-weave.zip` onto the drop area and choose **Continue**. On a phone, **Download first-weave.zip** is under **More**.

## Step 2: look at what you added

The guide points at three more parts of the Apply page. Each tip has a **Try it** line with one thing to do. Use **Continue** to move on, then **Done** to close the guide.

1. **Check your original ROM** highlights the **ROM** card (with the file's digital fingerprints, called checksums) and the **Simple** / **Detailed** switch in the header bar above. Switch to **Detailed** to also see **Files** and **Identify**, or stay on **Simple** for just **Checks**. Either view works for this tutorial.
2. **Patches and cheats** shows two independent changes. One changes `HELLO` to `ROM`, and the other changes `WORLD` to `WEAVER`. Cheats join the same list from **Add cheats to the patch order**; leave every cheat off to get this tutorial's expected output.
3. **Apply & download** highlights the output controls you use in the next step.

## Step 3: apply the patches

In **Apply**, check that the format dropdown next to the filename box shows **.nes**, then choose **Apply & download**.

This downloads the ROM itself, not a ZIP archive. The checksum in the next step describes that ROM.

Your browser downloads a new ROM. The sample ROM you started from is untouched.

<figure class="docs-screenshot-pair" aria-label="The practice ROM before and after both patches">
  <figure class="docs-screenshot">
    <img src="../screenshots/first-sample-hello-world.webp" alt="The original homebrew sample ROM displaying HELLO WORLD in an NES emulator" width="1024" height="768">
    <figcaption>Before: the clean practice ROM.</figcaption>
  </figure>
  <figure class="docs-screenshot">
    <img src="../screenshots/first-sample-rom-weaver.webp" alt="The homebrew sample ROM displaying ROM WEAVER after both patches" width="1024" height="768">
    <figcaption>After: both patches applied.</figcaption>
  </figure>
</figure>

## Step 4: check that you got the right bytes

1. Keep the downloaded ROM, then open [Checksum file](https://rom-weaver.com/file-checksum).
2. Add the downloaded ROM and wait for **Checksums** to show the results.
3. Paste the SHA-1 below into **Compare with an expected checksum**. Read the result under the field.

If you open the downloaded ROM in an emulator (such as rom-weaver's built-in [ROM Emulator](https://rom-weaver.com/rom-emulator)), the game shows `ROM WEAVER` on screen. To verify the file directly, compare its SHA-1 checksum:

```text
844b844c845dc99aa4f13a83b6c9cf639684ae8a
```

To check SHA-256 instead, select **SHA-256** under **Options** › **Checksums to calculate**, then choose **Calculate SHA-256** under **Checksums**. The same file has this value:

```text
7ac8001dcbcbff45cd5cebb5b0655192021fbbdf27533aa961347194ab3e836e
```

A match checks that you downloaded the expected result. [Checksums](../explanation/how-patching-works.md#what-a-checksum-proves-and-what-a-filename-does-not) explains what this comparison establishes.

To see the sample files for yourself, choose **Download a test weave** from **Patch a practice ROM** on the empty Apply page, or [download `first-weave.zip`](https://rom-weaver.com/first-weave.zip).

## If something looked different

This tutorial is written against the guided sample, so the usual surprises have simple causes:

- **The page was empty when it opened.** That is expected: the guide waits for you to add files. Choose **Continue** twice on the guide card to use the practice files.
- **No guide card appeared.** Open [guided Apply](https://rom-weaver.com/apply-rom-patches?guide=apply) again from this link. On the plain [Apply](https://rom-weaver.com/apply-rom-patches) page, the same guide is **Patch a practice ROM** › **Start a practice run** under the empty drop zone.
- **The button was greyed out.** Every file has to finish reading and checksumming first. The notice nearest the disabled button always says what it is still waiting for.
- **The patches were in the other order.** That is valid for this sample. Both patches target the original ROM, so either order produces the same result.
- **Your checksum did not match.** Confirm you applied both patches and that you are hashing the downloaded file rather than the sample you started from.

None of these can damage anything here. The files are homebrew, and your input files are never modified - rom-weaver always writes a new one.

## What you learned

You applied two independent patches, downloaded the result, and verified it with a checksum. You can also disable either patch and apply only the change you need. A real patch differs only in that you supply the game file.

<a id="step-5-try-the-other-two-samples"></a>

<a id="step-6-try-a-cheat-code-sample"></a>

## Try next (optional)

Once you finish this tutorial, you can try more guided runs with the same practice files:

- [Guided Create](https://rom-weaver.com/create-rom-patch?guide=create) makes a patch from two homebrew ROMs.
- [Guided Weave Patches](https://rom-weaver.com/weave-rom-patches?guide=weave) turns the Apply Patches sample into a patch-only release archive.
- [Guided Apply cheats](https://rom-weaver.com/apply-rom-patches?guide=apply-cheats) adds a working practice cheat code to the patch order.
- [Guided Create cheats](https://rom-weaver.com/create-rom-patch?guide=create-cheats) turns a working practice cheat code into a patch.

Because cheat codes change the patched ROM, do not expect Step 4's checksum if you turn a cheat on. [Guided practice runs](../reference/guided-runs.md) lists every guided run, its steps, and its files.

## Next

- [How to patch a ROM](../how-to/apply-rom-patches.md) when someone hands you a real patch.
- [How patching works](../explanation/how-patching-works.md) for what a checksum proves and why the exact starting file matters.
- [Your first apply in the terminal](cli-first-weave.md) to do the same thing from a command line.
