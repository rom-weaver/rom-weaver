use super::SaveFormatDefinition;

pub const MEMORY_CARD_MAGIC: &[u8] = b"Sony PS2 Memory Card Format ";
/// 8 MiB card with a 16-byte ECC trailer on each 512-byte page.
pub const MEMORY_CARD_ECC_SIZE: usize = 8_650_752;
/// 8 MiB card without ECC trailers.
pub const MEMORY_CARD_RAW_SIZE: usize = 8_388_608;

fn is_memory_card(bytes: &[u8]) -> bool {
    bytes.starts_with(MEMORY_CARD_MAGIC)
}

/// Raw 8 MiB card images (`.ps2`). The save container layer extracts the
/// game's save file before a game definition sees the bytes.
/// <https://github.com/ps2dev/mymc/blob/db5d9e1c141cbbc4ba4e374f73a0518a8d75b7ef/ps2mc.py>
pub const FORMATS: &[SaveFormatDefinition] = &[
    SaveFormatDefinition {
        id: "ps2_memory_card_8m_ecc",
        display_name: "Memory card 8 MiB with ECC",
        platform: "playstation-2",
        platform_name: "Sony PlayStation 2",
        supported_sizes: &[MEMORY_CARD_ECC_SIZE],
        signature: Some(is_memory_card),
    },
    SaveFormatDefinition {
        id: "ps2_memory_card_8m",
        display_name: "Memory card 8 MiB",
        platform: "playstation-2",
        platform_name: "Sony PlayStation 2",
        supported_sizes: &[MEMORY_CARD_RAW_SIZE],
        signature: Some(is_memory_card),
    },
];

/// The slot files that follow a .hack system file.
const DOT_HACK_SLOTS: [Ps2FileName; 12] = [
    Ps2FileName::Exact("dhdata01"),
    Ps2FileName::Exact("dhdata02"),
    Ps2FileName::Exact("dhdata03"),
    Ps2FileName::Exact("dhdata04"),
    Ps2FileName::Exact("dhdata05"),
    Ps2FileName::Exact("dhdata06"),
    Ps2FileName::Exact("dhdata07"),
    Ps2FileName::Exact("dhdata08"),
    Ps2FileName::Exact("dhdata09"),
    Ps2FileName::Exact("dhdata10"),
    Ps2FileName::Exact("dhdata11"),
    Ps2FileName::Exact("dhdata12"),
];

/// How a game names its save file inside the save directory.
#[derive(Clone, Copy, Debug)]
pub enum Ps2FileName {
    Exact(&'static str),
    /// The file carries the directory's own name.
    SameAsDirectory,
}

/// Where one game keeps its save inside a PS2 memory card, `.psu`, or `.psv`.
/// A directory belongs to the game when its name starts with `directory_prefix`.
#[derive(Clone, Copy, Debug)]
pub struct Ps2SaveFile {
    pub game: &'static str,
    pub directory_prefix: &'static str,
    pub file: Ps2FileName,
    /// Files of the same directory that follow `file` in the game's joined payload, in order.
    /// A directory without all of them is not the game's save.
    pub then: &'static [Ps2FileName],
}

impl Ps2FileName {
    pub fn is(&self, file: &str, directory: &str) -> bool {
        match self {
            Ps2FileName::Exact(name) => file == *name,
            Ps2FileName::SameAsDirectory => file == directory,
        }
    }
}

impl Ps2SaveFile {
    pub fn matches(&self, directory: &str, file: &str) -> bool {
        directory.starts_with(self.directory_prefix) && self.file.is(file, directory)
    }
}

const JAK_BANKS: [Ps2FileName; 7] = [
    Ps2FileName::Exact("bank1.bin"),
    Ps2FileName::Exact("bank2.bin"),
    Ps2FileName::Exact("bank3.bin"),
    Ps2FileName::Exact("bank4.bin"),
    Ps2FileName::Exact("bank5.bin"),
    Ps2FileName::Exact("bank6.bin"),
    Ps2FileName::Exact("bank7.bin"),
];

const FIVE_SAVE_FILES: [Ps2FileName; 4] = [
    Ps2FileName::Exact("save1.bin"),
    Ps2FileName::Exact("save2.bin"),
    Ps2FileName::Exact("save3.bin"),
    Ps2FileName::Exact("save4.bin"),
];

const FOUR_SAVE_FILES: [Ps2FileName; 3] = [
    Ps2FileName::Exact("save1.bin"),
    Ps2FileName::Exact("save2.bin"),
    Ps2FileName::Exact("save3.bin"),
];

/// The save-file location of every PS2 catalog game, one row per region.
pub const SAVE_FILES: &[Ps2SaveFile] = &[
    // 007: Agent Under Fire: Europe, USA, Korea.
    save_file(
        "007-agent-under-fire-ps2",
        "BESLES-50539",
        Ps2FileName::Exact("Savegame"),
    ),
    save_file(
        "007-agent-under-fire-ps2",
        "BASLUS-20265",
        Ps2FileName::Exact("Savegame"),
    ),
    save_file(
        "007-agent-under-fire-ps2",
        "BISLPM-67505",
        Ps2FileName::Exact("Savegame"),
    ),
    // Dead or Alive 2: Europe, USA, Japan.
    same_name("dead-or-alive-2-ps2", "BESCES-50003"),
    same_name("dead-or-alive-2-ps2", "BASLUS-20071"),
    same_name("dead-or-alive-2-ps2", "BISLPS-25026"),
    // The Bouncer: Europe, USA, Japan.
    same_name("the-bouncer-ps2", "BESCES-50241"),
    same_name("the-bouncer-ps2", "BASLUS-20069"),
    same_name("the-bouncer-ps2", "BISLPS-25023"),
    // Dragon Ball Z: Budokai Tenkaichi 2: Europe, USA, Japan, Korea.
    same_name("dragon-ball-z-budokai-tenkaichi-2-ps2", "BESLES-54164DBZT2"),
    same_name("dragon-ball-z-budokai-tenkaichi-2-ps2", "BASLUS-21441DBZT2"),
    same_name("dragon-ball-z-budokai-tenkaichi-2-ps2", "BISLPS-25690DBZSN"),
    same_name("dragon-ball-z-budokai-tenkaichi-2-ps2", "BKSLKA-25397DBZSN"),
    // Grandia II: Europe, USA, Japan/Asia; one directory per slot.
    same_name("grandia-ii-ps2", "BESLES-50498G"),
    same_name("grandia-ii-ps2", "BASLUS-20194G"),
    same_name("grandia-ii-ps2", "BISLPM-65081G"),
    // Shin Megami Tensei: Lucifer's Call: Europe and USA; one directory per slot.
    same_name("shin-megami-tensei-lucifer-s-call-ps2", "BESLES-53363"),
    same_name("shin-megami-tensei-lucifer-s-call-ps2", "BASLUS-20911"),
    // Dragon Quest: The Journey of the Cursed King: Europe/Australia, USA, Japan/Asia; one directory per slot.
    same_name(
        "dragon-quest-the-journey-of-the-cursed-king-ps2",
        "BESLES-53974dq8_",
    ),
    same_name(
        "dragon-quest-the-journey-of-the-cursed-king-ps2",
        "BASLUS-21207dq8_",
    ),
    same_name(
        "dragon-quest-the-journey-of-the-cursed-king-ps2",
        "BISLPM-65888dq8_",
    ),
    // Kingdom Hearts II: Europe/Australia, USA, France, Germany, Italy, Spain; one directory per slot.
    same_name("kingdom-hearts-ii-ps2", "BESLES-54114"),
    same_name("kingdom-hearts-ii-ps2", "BASLUS-21005-"),
    same_name("kingdom-hearts-ii-ps2", "BESLES-54232-"),
    same_name("kingdom-hearts-ii-ps2", "BESLES-54233-"),
    same_name("kingdom-hearts-ii-ps2", "BESLES-54234-"),
    same_name("kingdom-hearts-ii-ps2", "BESLES-54235-"),
    // Final Fantasy X: every region's `FF0906NN` directory except the original Japanese release, whose real saves store a zero checksum; one directory per slot.
    same_name("final-fantasy-x-ps2", "BESCES-50490FF0906"),
    same_name("final-fantasy-x-ps2", "BASLUS-20312FF0906"),
    same_name("final-fantasy-x-ps2", "BISLPS-25088FF0906"),
    same_name("final-fantasy-x-ps2", "BESCES-50491FF0906"),
    same_name("final-fantasy-x-ps2", "BESCES-50492FF0906"),
    same_name("final-fantasy-x-ps2", "BESCES-50493FF0906"),
    same_name("final-fantasy-x-ps2", "BESCES-50494FF0906"),
    same_name("final-fantasy-x-ps2", "BISLPM-65115FF0906"),
    same_name("final-fantasy-x-ps2", "BKSLPM-67513FF0906"),
    // Kingdom Hearts: Europe/Australia, USA, France, Germany, Italy, Spain; one directory per slot.
    same_name("kingdom-hearts-ps2", "BESCES-50967-"),
    same_name("kingdom-hearts-ps2", "BASLUS-20370-"),
    same_name("kingdom-hearts-ps2", "BESCES-50968-"),
    same_name("kingdom-hearts-ps2", "BESCES-50969-"),
    same_name("kingdom-hearts-ps2", "BESCES-50970-"),
    same_name("kingdom-hearts-ps2", "BESCES-50971-"),
    // Devil May Cry: Europe, USA, Japan, Korea; ten slot files and the system file per directory.
    save_file(
        "devil-may-cry-ps2-slot-1",
        "BESLES-50358",
        Ps2FileName::Exact("SaveData-00"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-2",
        "BESLES-50358",
        Ps2FileName::Exact("SaveData-01"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-3",
        "BESLES-50358",
        Ps2FileName::Exact("SaveData-02"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-4",
        "BESLES-50358",
        Ps2FileName::Exact("SaveData-03"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-5",
        "BESLES-50358",
        Ps2FileName::Exact("SaveData-04"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-6",
        "BESLES-50358",
        Ps2FileName::Exact("SaveData-05"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-7",
        "BESLES-50358",
        Ps2FileName::Exact("SaveData-06"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-8",
        "BESLES-50358",
        Ps2FileName::Exact("SaveData-07"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-9",
        "BESLES-50358",
        Ps2FileName::Exact("SaveData-08"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-10",
        "BESLES-50358",
        Ps2FileName::Exact("SaveData-09"),
    ),
    same_name("devil-may-cry-ps2-system", "BESLES-50358"),
    save_file(
        "devil-may-cry-ps2-slot-1",
        "BASLUS-20216",
        Ps2FileName::Exact("SaveData-00"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-2",
        "BASLUS-20216",
        Ps2FileName::Exact("SaveData-01"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-3",
        "BASLUS-20216",
        Ps2FileName::Exact("SaveData-02"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-4",
        "BASLUS-20216",
        Ps2FileName::Exact("SaveData-03"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-5",
        "BASLUS-20216",
        Ps2FileName::Exact("SaveData-04"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-6",
        "BASLUS-20216",
        Ps2FileName::Exact("SaveData-05"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-7",
        "BASLUS-20216",
        Ps2FileName::Exact("SaveData-06"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-8",
        "BASLUS-20216",
        Ps2FileName::Exact("SaveData-07"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-9",
        "BASLUS-20216",
        Ps2FileName::Exact("SaveData-08"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-10",
        "BASLUS-20216",
        Ps2FileName::Exact("SaveData-09"),
    ),
    same_name("devil-may-cry-ps2-system", "BASLUS-20216"),
    save_file(
        "devil-may-cry-ps2-slot-1",
        "BISLPM-65038",
        Ps2FileName::Exact("SaveData-00"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-2",
        "BISLPM-65038",
        Ps2FileName::Exact("SaveData-01"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-3",
        "BISLPM-65038",
        Ps2FileName::Exact("SaveData-02"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-4",
        "BISLPM-65038",
        Ps2FileName::Exact("SaveData-03"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-5",
        "BISLPM-65038",
        Ps2FileName::Exact("SaveData-04"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-6",
        "BISLPM-65038",
        Ps2FileName::Exact("SaveData-05"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-7",
        "BISLPM-65038",
        Ps2FileName::Exact("SaveData-06"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-8",
        "BISLPM-65038",
        Ps2FileName::Exact("SaveData-07"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-9",
        "BISLPM-65038",
        Ps2FileName::Exact("SaveData-08"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-10",
        "BISLPM-65038",
        Ps2FileName::Exact("SaveData-09"),
    ),
    same_name("devil-may-cry-ps2-system", "BISLPM-65038"),
    save_file(
        "devil-may-cry-ps2-slot-1",
        "BISLPM-67502",
        Ps2FileName::Exact("SaveData-00"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-2",
        "BISLPM-67502",
        Ps2FileName::Exact("SaveData-01"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-3",
        "BISLPM-67502",
        Ps2FileName::Exact("SaveData-02"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-4",
        "BISLPM-67502",
        Ps2FileName::Exact("SaveData-03"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-5",
        "BISLPM-67502",
        Ps2FileName::Exact("SaveData-04"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-6",
        "BISLPM-67502",
        Ps2FileName::Exact("SaveData-05"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-7",
        "BISLPM-67502",
        Ps2FileName::Exact("SaveData-06"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-8",
        "BISLPM-67502",
        Ps2FileName::Exact("SaveData-07"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-9",
        "BISLPM-67502",
        Ps2FileName::Exact("SaveData-08"),
    ),
    save_file(
        "devil-may-cry-ps2-slot-10",
        "BISLPM-67502",
        Ps2FileName::Exact("SaveData-09"),
    ),
    same_name("devil-may-cry-ps2-system", "BISLPM-67502"),
    // SoulCalibur II (region profiles) and TimeSplitters 2 (options file).
    same_name("soulcalibur-ii-ps2-europe", "BESLES-51799SC2"),
    same_name("soulcalibur-ii-ps2-usa", "BASLUS-20643SC2"),
    same_name("soulcalibur-ii-ps2-japan", "BISLPS-25230SC2"),
    same_name("soulcalibur-ii-ps2-korea", "BKSCKA-20016SC2"),
    same_name("timesplitters-2-ps2", "BESLES-50877-TS2-OPT"),
    same_name("timesplitters-2-ps2", "BASLUS-20314-TS2-OPT"),
    same_name("timesplitters-2-ps2", "BISLPS-25207-TS2-OPT"),
    // .hack: the system file, then the twelve slot files.
    joined(
        "dot-hack-infection-ps2-europe",
        "BESLES-52237DOTHACK",
        &DOT_HACK_SLOTS,
    ),
    joined(
        "dot-hack-infection-ps2-usa-japan",
        "BASLUS-20267DOTHACK",
        &DOT_HACK_SLOTS,
    ),
    joined(
        "dot-hack-infection-ps2-usa-japan",
        "BISLPS-25121DOTHACK",
        &DOT_HACK_SLOTS,
    ),
    joined(
        "dot-hack-mutation-ps2-europe-usa",
        "BESLES-52467DOTHACK",
        &DOT_HACK_SLOTS,
    ),
    joined(
        "dot-hack-mutation-ps2-europe-usa",
        "BASLUS-20562DOTHACK",
        &DOT_HACK_SLOTS,
    ),
    joined(
        "dot-hack-mutation-ps2-japan",
        "BISLPS-25143DOTHACK",
        &DOT_HACK_SLOTS,
    ),
    joined(
        "dot-hack-outbreak-ps2-europe-usa",
        "BESLES-52469DOTHACK",
        &DOT_HACK_SLOTS,
    ),
    joined(
        "dot-hack-outbreak-ps2-europe-usa",
        "BASLUS-20563DOTHACK",
        &DOT_HACK_SLOTS,
    ),
    joined(
        "dot-hack-outbreak-ps2-japan",
        "BISLPS-25158DOTHACK",
        &DOT_HACK_SLOTS,
    ),
    joined(
        "dot-hack-quarantine-ps2",
        "BESLES-52468DOTHACK",
        &DOT_HACK_SLOTS,
    ),
    joined(
        "dot-hack-quarantine-ps2",
        "BASLUS-20564DOTHACK",
        &DOT_HACK_SLOTS,
    ),
    joined(
        "dot-hack-quarantine-ps2",
        "BISLPS-25202DOTHACK",
        &DOT_HACK_SLOTS,
    ),
    // The banks of the four save files, or the slot files, in order.
    split(
        "jak-and-daxter-ps2",
        "BASCUS-97124",
        "bank0.bin",
        &JAK_BANKS,
    ),
    split(
        "jak-and-daxter-ps2",
        "BESCES-50361",
        "bank0.bin",
        &JAK_BANKS,
    ),
    split("jak-ii-ps2", "BASCUS-97265", "bank0.bin", &JAK_BANKS),
    split("jak-ii-ps2", "BESCES-51608", "bank0.bin", &JAK_BANKS),
    split(
        "ratchet-and-clank-ps2",
        "BASCUS-97199",
        "save0.bin",
        &FIVE_SAVE_FILES,
    ),
    split(
        "ratchet-and-clank-ps2",
        "BESCES-50916",
        "save0.bin",
        &FIVE_SAVE_FILES,
    ),
    split(
        "ratchet-and-clank-going-commando-ps2",
        "BASCUS-97268",
        "save0.bin",
        &FOUR_SAVE_FILES,
    ),
    split(
        "ratchet-and-clank-going-commando-ps2",
        "BESCES-51607",
        "save0.bin",
        &FOUR_SAVE_FILES,
    ),
    split(
        "ratchet-and-clank-up-your-arsenal-ps2",
        "BASCUS-97353",
        "save0.bin",
        &FOUR_SAVE_FILES,
    ),
    split(
        "ratchet-and-clank-up-your-arsenal-ps2",
        "BESCES-52456",
        "save0.bin",
        &FOUR_SAVE_FILES,
    ),
    // Persona 3, Persona 3 FES, and Persona 4.
    same_name("persona-3-ps2-europe-usa", "BESLES-55018Save"),
    same_name("persona-3-ps2-europe-usa", "BASLUS-21569Save"),
    same_name("persona-3-ps2-japan-korea", "BISLPM-66445Save"),
    same_name("persona-3-ps2-japan-korea", "BKSCKA-20099Save"),
    same_name("persona-3-fes-ps2-europe-usa", "BESLES-55354Save"),
    same_name("persona-3-fes-ps2-europe-usa", "BASLUS-21621Save"),
    same_name("persona-3-fes-ps2-japan-korea", "BISLPM-66690Save"),
    same_name("persona-3-fes-ps2-japan-korea", "BKSCKA-20109Save"),
    same_name("persona-4-ps2", "BASLUS-21782Save"),
];

const fn same_name(game: &'static str, directory_prefix: &'static str) -> Ps2SaveFile {
    save_file(game, directory_prefix, Ps2FileName::SameAsDirectory)
}

const fn save_file(
    game: &'static str,
    directory_prefix: &'static str,
    file: Ps2FileName,
) -> Ps2SaveFile {
    Ps2SaveFile {
        game,
        directory_prefix,
        file,
        then: &[],
    }
}

/// A game whose payload is `first` followed by `then`.
const fn split(
    game: &'static str,
    directory_prefix: &'static str,
    first: &'static str,
    then: &'static [Ps2FileName],
) -> Ps2SaveFile {
    Ps2SaveFile {
        game,
        directory_prefix,
        file: Ps2FileName::Exact(first),
        then,
    }
}

/// A game whose payload is the directory's own file followed by `then`.
const fn joined(
    game: &'static str,
    directory_prefix: &'static str,
    then: &'static [Ps2FileName],
) -> Ps2SaveFile {
    Ps2SaveFile {
        game,
        directory_prefix,
        file: Ps2FileName::SameAsDirectory,
        then,
    }
}
