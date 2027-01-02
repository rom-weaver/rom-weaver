import { fireEvent } from "@testing-library/react";
import { onFindRequest, type ScopedFindRequest } from "../../src/webapp/find-scope.ts";

/** Presses the page's search button and returns what it asked Find for, so a test can deliver a pick. */
export const openFindFromField = (): ScopedFindRequest => {
  let request: ScopedFindRequest | undefined;
  const stop = onFindRequest((asked) => {
    request = asked;
  });
  const button = document.querySelector<HTMLButtonElement>(".identify-search-open");
  if (!button) throw new Error("the search button is missing");
  fireEvent.click(button);
  stop();
  if (!request) throw new Error("the search button did not ask for Find");
  return request;
};
