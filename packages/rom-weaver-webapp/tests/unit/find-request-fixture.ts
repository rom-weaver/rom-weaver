import { fireEvent } from "@testing-library/react";
import { onFindRequest, type ScopedFindRequest } from "../../src/webapp/find-scope.ts";

/** Presses the page's search field and returns what it asked Find for, so a test can deliver a pick. */
export const openFindFromField = (): ScopedFindRequest => {
  let request: ScopedFindRequest | undefined;
  const stop = onFindRequest((asked) => {
    request = asked;
  });
  const field = document.querySelector<HTMLButtonElement>(".identify-search-open");
  if (!field) throw new Error("the search field is missing");
  fireEvent.click(field);
  stop();
  if (!request) throw new Error("the search field did not ask for Find");
  return request;
};
