/**
 * Engine digest that names a disc the same in its plain image and in its compressed containers. The engine reports
 * it next to `sha1`, and only for a file that starts with a raw CD data track or for an extracted GameCube disc.
 */
const DISC_ID_ALGORITHM = "disc-id";

export { DISC_ID_ALGORITHM };
