// Android hides the page while a native file picker is open. The page gets no other sign of it.
let isInputPickerOpen = false;

const setInputPickerOpen = (isOpen: boolean) => (event: Event) => {
  const { target } = event;
  if (target instanceof HTMLInputElement && target.type === "file") isInputPickerOpen = isOpen;
};

// The listeners capture, because a form may stop these events from bubbling.
if (typeof window !== "undefined") {
  window.addEventListener("click", setInputPickerOpen(true), true);
  window.addEventListener("change", setInputPickerOpen(false), true);
  window.addEventListener("cancel", setInputPickerOpen(false), true);
}

export const isFilePickerOpen = () => isInputPickerOpen;
