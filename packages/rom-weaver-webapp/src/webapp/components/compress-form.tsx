import { ConvertForm, type ConvertFormProps } from "./convert-form.tsx";

type CompressFormProps = Pick<
  ConvertFormProps,
  "onSessionChange" | "onUseFilesInTrim" | "pageDrop" | "requestedFormat"
>;

/** The Compress page: Convert's form, opening each added archive to choose the files inside. */
const CompressForm = (props: CompressFormProps) => (
  <section className="panel compress-tool">
    <ConvertForm {...props} page="compress" />
  </section>
);

export { CompressForm, type CompressFormProps };
