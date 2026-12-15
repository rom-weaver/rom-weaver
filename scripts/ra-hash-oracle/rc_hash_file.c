/* Prints the rcheevos RetroAchievements hash of a file: rc_hash_file <console-id> <path>. */
#include <stdio.h>
#include <stdlib.h>

#include "rc_hash.h"

int main(int argc, char** argv) {
  char hash[33];
  if (argc != 3) {
    fprintf(stderr, "usage: %s <console-id> <path>\n", argv[0]);
    return 2;
  }
  rc_hash_init_default_cdreader();
  if (!rc_hash_generate_from_file(hash, (uint32_t)strtoul(argv[1], NULL, 10), argv[2])) {
    fprintf(stderr, "rc_hash_generate_from_file failed for %s\n", argv[2]);
    return 1;
  }
  printf("%s\n", hash);
  return 0;
}
