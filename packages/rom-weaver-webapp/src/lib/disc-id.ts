/**
 * Engine digest that names a disc the same in its plain image and in its compressed containers. The engine reports
 * it next to `sha1`. It does so only for an extracted GameCube disc or a file starting with a raw CD data track.
 */
const DISC_ID_ALGORITHM = "disc-id";

export { DISC_ID_ALGORITHM };
