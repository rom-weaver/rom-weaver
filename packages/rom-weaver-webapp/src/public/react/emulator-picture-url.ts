import { useEffect, useState } from "react";

/** The object URL of a picture's bytes, for as long as it is shown. */
const usePictureUrl = (bytes: Uint8Array | undefined) => {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!bytes || typeof URL.createObjectURL !== "function") return undefined;
    const next = URL.createObjectURL(new Blob([new Uint8Array(bytes)]));
    setUrl(next);
    return () => {
      setUrl(undefined);
      URL.revokeObjectURL(next);
    };
  }, [bytes]);
  return url;
};

export { usePictureUrl };
