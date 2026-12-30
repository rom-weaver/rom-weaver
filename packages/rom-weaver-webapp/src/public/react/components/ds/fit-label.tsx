/** A label with a shorter form for narrow result cards. CSS shows one of the two (result-actions.css). */
type FitText = { full: string; short?: string };

const FitLabel = ({ full, short }: FitText) =>
  short && short !== full ? (
    <>
      <span className="fit-full">{full}</span>
      <span className="fit-short">{short}</span>
    </>
  ) : (
    full
  );

export { FitLabel, type FitText };
