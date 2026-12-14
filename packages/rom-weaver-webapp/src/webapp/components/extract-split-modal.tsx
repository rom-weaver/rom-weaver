import { Modal } from "../../public/react/components/ds/modal.tsx";
import { SelectionTree } from "../../public/react/components/ds/selection.tsx";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";

type ExtractSplitModalProps = {
  /** The CHD awaiting a choice; the modal is closed while this is `null`. */
  file: File | null;
  onCancel: () => void;
  onChoose: (file: File, splitBin: boolean) => void;
};

/** Asks whether a multi-track CD CHD extracts as one merged BIN or one BIN per track. */
const ExtractSplitModal = ({ file, onCancel, onChoose }: ExtractSplitModalProps) => {
  const localizer = useUiLocalizer();
  return (
    <Modal
      onClose={onCancel}
      open={!!file}
      subtitle={localizer.message("ui.extract.splitSubtitle")}
      title={file?.name}
      variant="select-modal"
    >
      <SelectionTree
        items={[
          {
            id: "merged",
            name: localizer.message("ui.extract.mergedBin"),
            note: localizer.message("ui.extract.mergedBinNote"),
            selectable: true,
          },
          {
            id: "split",
            name: localizer.message("ui.extract.splitBin"),
            note: localizer.message("ui.extract.splitBinNote"),
            selectable: true,
          },
        ]}
        onSelect={(id) => {
          if (file) onChoose(file, id === "split");
        }}
      />
    </Modal>
  );
};

export { ExtractSplitModal };
