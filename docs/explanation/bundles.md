# What a weave is

A ROM Weaver weave records a repeatable ROM patch recipe—patches, order, and expected checksums—so another user can apply it reliably.

<a id="what-a-bundle-is"></a>

<!-- START doctoc -->
## Table of contents

- [The problem it solves](#the-problem-it-solves)
- [What it contains](#what-it-contains)
- [What it is not](#what-it-is-not)
- [Why the order lives in the file](#why-the-order-lives-in-the-file)
  - [Authored checks and execution inputs](#authored-checks-and-execution-inputs)
  - [Shared data and repeated evidence](#shared-data-and-repeated-evidence)
- [When to make one](#when-to-make-one)
- [Links can carry them](#links-can-carry-them)
- [Related](#related)

<!-- END doctoc -->

## The problem it solves

Multi-patch releases depend on the right ROM, patch order, options, and checksums. A weave records these requirements in a file ROM Weaver can read, preventing missed steps.

## What it contains

The JSON recipe, conventionally named `rom-weaver-weave.json`, can record:

- which clean ROM is expected;
- the patch files and their order;
- which patches are required and which are optional;
- patch names, authors, versions, and descriptions;
- expected checksums before and after each step;
- cheat selections to bake into the ROM after the patches;
- a CD-quality music add-on pack (MSU-1) for a Super Nintendo ROM (version 2 recipes only);
- output filename, header policy, and expected checksums. Compression remains the applying user's choice.

An archive can carry the recipe and its patch files together. A recipe can also reference local paths or download URLs.

Older `rom-weaver-bundle.json` recipes remain readable with the same version 1 and version 2 fields.

The machine-readable definition is [`rom-weaver-weave-v2.schema.json`](../rom-weaver-weave-v2.schema.json).

## What it is not

**A weave is not a pre-patched game.** Patch-only weaves record ROM checksums; users supply matching ROM bytes.

A weave can include ROM bytes, but packaging does not grant redistribution rights.

**A weave is not release notes.** Release notes still explain what the patches change.

## Why the order lives in the file

By default, patches run one after another, each modifying the result of the selected patches before it. A weave can also keep patches for separate disc tracks or files independent, so patches on one track do not affect another. If an optional patch is turned off, later patches continue from the previous enabled step.

A patch can also be locked to one specific earlier patch's output. That keeps its dependency intact even if other patches move or optional choices change. That earlier patch must stay enabled and run first. For multi-file discs or archives, each step targets its matching file inside the package—or a single standalone ROM when there is only one file to patch. See [execution targets](../reference/cli.md#bundle-execution-targets) for the exact CLI rules.

For example, patches A, optional B, and C can run in order on Track 1 while D modifies Track 2. With B enabled, C patches B's result; with B turned off, C patches A's result. A step locked to A always reads A's output, regardless of B. The weave keeps these relationships when saved and reopened.

### Authored checks and execution inputs

A weave remembers both which original file a patch was made for and which step's output it actually modifies during a run. Patches can share one starting file while still modifying combined results one after another, even when a patch's own embedded output checksum only matches a standalone run.

Version 2 weaves store that starting-file rule and any per-patch exceptions directly in the file, while version 1 weaves still work automatically. The identify database can supply missing game checks without changing the saved recipe, and multi-track discs inherit track checks unless they set their own. See [execution targets](../reference/cli.md#bundle-execution-targets) for the exact matching rules.

### Shared data and repeated evidence

A weave stores each file's check details once and links to them wherever needed, rather than repeating them. Identical patch files are stored only once, and picking one disc track keeps its link to the parent disc without copying the whole game.

## When to make one

Weaves help releases with several patches, optional pieces, or automatic ROM checks. A single patch without options may only need its file and a documented checksum.

## Links can carry them

A link can preload a remotely hosted recipe. The browser downloads the recipe and its patches, then applies them locally. Whether your browser can download files from another website depends on that server's sharing rules (CORS policy).

[Open a hosted weave](../how-to/create-bundles.md#open-a-hosted-bundle-in-apply) gives the link format. [Webapp integration](../hosting/webapp-integration.md) documents the host requirements.

## Related

- [Share multiple ROM patches as one weave](../how-to/create-bundles.md) in the browser.
- [Create weaves from the CLI](../how-to/cli-bundles.md) for scripted releases.
- [Choosing a patch format](patch-formats.md) for what goes inside one.
