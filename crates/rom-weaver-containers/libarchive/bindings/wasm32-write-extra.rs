#[allow(unused_imports)]
use libc::{stat, FILE};
pub use libc::{dev_t, wchar_t};
// quality-reason: libc marks musl's time_t deprecated; this alias keeps the type, not the warning.
#[allow(deprecated)]
pub type time_t = libc::time_t;
#[cfg(not(windows))]
pub use libc::mode_t;
#[cfg(windows)]
pub type mode_t = ::std::os::raw::c_ushort;

pub const ARCHIVE_VERSION_NUMBER: i32 = 3008012;
pub const ARCHIVE_VERSION_ONLY_STRING: &[u8; 7] = b"3.8.12\0";
pub const ARCHIVE_VERSION_STRING: &[u8; 18] = b"libarchive 3.8.12\0";
pub const ARCHIVE_EOF: i32 = 1;
pub const ARCHIVE_OK: i32 = 0;
pub const ARCHIVE_RETRY: i32 = -10;
pub const ARCHIVE_WARN: i32 = -20;
pub const ARCHIVE_FAILED: i32 = -25;
pub const ARCHIVE_FATAL: i32 = -30;
pub const ARCHIVE_FILTER_NONE: i32 = 0;
pub const ARCHIVE_FILTER_GZIP: i32 = 1;
pub const ARCHIVE_FILTER_BZIP2: i32 = 2;
pub const ARCHIVE_FILTER_COMPRESS: i32 = 3;
pub const ARCHIVE_FILTER_PROGRAM: i32 = 4;
pub const ARCHIVE_FILTER_LZMA: i32 = 5;
pub const ARCHIVE_FILTER_XZ: i32 = 6;
pub const ARCHIVE_FILTER_UU: i32 = 7;
pub const ARCHIVE_FILTER_RPM: i32 = 8;
pub const ARCHIVE_FILTER_LZIP: i32 = 9;
pub const ARCHIVE_FILTER_LRZIP: i32 = 10;
pub const ARCHIVE_FILTER_LZOP: i32 = 11;
pub const ARCHIVE_FILTER_GRZIP: i32 = 12;
pub const ARCHIVE_FILTER_LZ4: i32 = 13;
pub const ARCHIVE_FILTER_ZSTD: i32 = 14;
pub const ARCHIVE_FILTER_B64: i32 = 15;
pub const ARCHIVE_COMPRESSION_NONE: i32 = 0;
pub const ARCHIVE_COMPRESSION_GZIP: i32 = 1;
pub const ARCHIVE_COMPRESSION_BZIP2: i32 = 2;
pub const ARCHIVE_COMPRESSION_COMPRESS: i32 = 3;
pub const ARCHIVE_COMPRESSION_PROGRAM: i32 = 4;
pub const ARCHIVE_COMPRESSION_LZMA: i32 = 5;
pub const ARCHIVE_COMPRESSION_XZ: i32 = 6;
pub const ARCHIVE_COMPRESSION_UU: i32 = 7;
pub const ARCHIVE_COMPRESSION_RPM: i32 = 8;
pub const ARCHIVE_COMPRESSION_LZIP: i32 = 9;
pub const ARCHIVE_COMPRESSION_LRZIP: i32 = 10;
pub const ARCHIVE_COMPRESSION_B64: i32 = 15;
pub const ARCHIVE_FORMAT_BASE_MASK: i32 = 16711680;
pub const ARCHIVE_FORMAT_CPIO: i32 = 65536;
pub const ARCHIVE_FORMAT_CPIO_POSIX: i32 = 65537;
pub const ARCHIVE_FORMAT_CPIO_BIN_LE: i32 = 65538;
pub const ARCHIVE_FORMAT_CPIO_BIN_BE: i32 = 65539;
pub const ARCHIVE_FORMAT_CPIO_SVR4_NOCRC: i32 = 65540;
pub const ARCHIVE_FORMAT_CPIO_SVR4_CRC: i32 = 65541;
pub const ARCHIVE_FORMAT_CPIO_AFIO_LARGE: i32 = 65542;
pub const ARCHIVE_FORMAT_CPIO_PWB: i32 = 65543;
pub const ARCHIVE_FORMAT_SHAR: i32 = 131072;
pub const ARCHIVE_FORMAT_SHAR_BASE: i32 = 131073;
pub const ARCHIVE_FORMAT_SHAR_DUMP: i32 = 131074;
pub const ARCHIVE_FORMAT_TAR: i32 = 196608;
pub const ARCHIVE_FORMAT_TAR_USTAR: i32 = 196609;
pub const ARCHIVE_FORMAT_TAR_PAX_INTERCHANGE: i32 = 196610;
pub const ARCHIVE_FORMAT_TAR_PAX_RESTRICTED: i32 = 196611;
pub const ARCHIVE_FORMAT_TAR_GNUTAR: i32 = 196612;
pub const ARCHIVE_FORMAT_ISO9660: i32 = 262144;
pub const ARCHIVE_FORMAT_ISO9660_ROCKRIDGE: i32 = 262145;
pub const ARCHIVE_FORMAT_ZIP: i32 = 327680;
pub const ARCHIVE_FORMAT_EMPTY: i32 = 393216;
pub const ARCHIVE_FORMAT_AR: i32 = 458752;
pub const ARCHIVE_FORMAT_AR_GNU: i32 = 458753;
pub const ARCHIVE_FORMAT_AR_BSD: i32 = 458754;
pub const ARCHIVE_FORMAT_MTREE: i32 = 524288;
pub const ARCHIVE_FORMAT_RAW: i32 = 589824;
pub const ARCHIVE_FORMAT_XAR: i32 = 655360;
pub const ARCHIVE_FORMAT_LHA: i32 = 720896;
pub const ARCHIVE_FORMAT_CAB: i32 = 786432;
pub const ARCHIVE_FORMAT_RAR: i32 = 851968;
pub const ARCHIVE_FORMAT_7ZIP: i32 = 917504;
pub const ARCHIVE_FORMAT_WARC: i32 = 983040;
pub const ARCHIVE_FORMAT_RAR_V5: i32 = 1048576;
pub const ARCHIVE_READ_FORMAT_CAPS_NONE: i32 = 0;
pub const ARCHIVE_READ_FORMAT_CAPS_ENCRYPT_DATA: i32 = 1;
pub const ARCHIVE_READ_FORMAT_CAPS_ENCRYPT_METADATA: i32 = 2;
pub const ARCHIVE_READ_FORMAT_ENCRYPTION_UNSUPPORTED: i32 = -2;
pub const ARCHIVE_READ_FORMAT_ENCRYPTION_DONT_KNOW: i32 = -1;
pub const ARCHIVE_EXTRACT_OWNER: i32 = 1;
pub const ARCHIVE_EXTRACT_PERM: i32 = 2;
pub const ARCHIVE_EXTRACT_TIME: i32 = 4;
pub const ARCHIVE_EXTRACT_NO_OVERWRITE: i32 = 8;
pub const ARCHIVE_EXTRACT_UNLINK: i32 = 16;
pub const ARCHIVE_EXTRACT_ACL: i32 = 32;
pub const ARCHIVE_EXTRACT_FFLAGS: i32 = 64;
pub const ARCHIVE_EXTRACT_XATTR: i32 = 128;
pub const ARCHIVE_EXTRACT_SECURE_SYMLINKS: i32 = 256;
pub const ARCHIVE_EXTRACT_SECURE_NODOTDOT: i32 = 512;
pub const ARCHIVE_EXTRACT_NO_AUTODIR: i32 = 1024;
pub const ARCHIVE_EXTRACT_NO_OVERWRITE_NEWER: i32 = 2048;
pub const ARCHIVE_EXTRACT_SPARSE: i32 = 4096;
pub const ARCHIVE_EXTRACT_MAC_METADATA: i32 = 8192;
pub const ARCHIVE_EXTRACT_NO_HFS_COMPRESSION: i32 = 16384;
pub const ARCHIVE_EXTRACT_HFS_COMPRESSION_FORCED: i32 = 32768;
pub const ARCHIVE_EXTRACT_SECURE_NOABSOLUTEPATHS: i32 = 65536;
pub const ARCHIVE_EXTRACT_CLEAR_NOCHANGE_FFLAGS: i32 = 131072;
pub const ARCHIVE_EXTRACT_SAFE_WRITES: i32 = 262144;
pub const ARCHIVE_READDISK_RESTORE_ATIME: i32 = 1;
pub const ARCHIVE_READDISK_HONOR_NODUMP: i32 = 2;
pub const ARCHIVE_READDISK_MAC_COPYFILE: i32 = 4;
pub const ARCHIVE_READDISK_NO_TRAVERSE_MOUNTS: i32 = 8;
pub const ARCHIVE_READDISK_NO_XATTR: i32 = 16;
pub const ARCHIVE_READDISK_NO_ACL: i32 = 32;
pub const ARCHIVE_READDISK_NO_FFLAGS: i32 = 64;
pub const ARCHIVE_READDISK_NO_SPARSE: i32 = 128;
pub const ARCHIVE_MATCH_MTIME: i32 = 256;
pub const ARCHIVE_MATCH_CTIME: i32 = 512;
pub const ARCHIVE_MATCH_NEWER: i32 = 1;
pub const ARCHIVE_MATCH_OLDER: i32 = 2;
pub const ARCHIVE_MATCH_EQUAL: i32 = 16;
pub const ARCHIVE_ENTRY_DIGEST_MD5: i32 = 1;
pub const ARCHIVE_ENTRY_DIGEST_RMD160: i32 = 2;
pub const ARCHIVE_ENTRY_DIGEST_SHA1: i32 = 3;
pub const ARCHIVE_ENTRY_DIGEST_SHA256: i32 = 4;
pub const ARCHIVE_ENTRY_DIGEST_SHA384: i32 = 5;
pub const ARCHIVE_ENTRY_DIGEST_SHA512: i32 = 6;
pub const ARCHIVE_ENTRY_ACL_EXECUTE: i32 = 1;
pub const ARCHIVE_ENTRY_ACL_WRITE: i32 = 2;
pub const ARCHIVE_ENTRY_ACL_READ: i32 = 4;
pub const ARCHIVE_ENTRY_ACL_READ_DATA: i32 = 8;
pub const ARCHIVE_ENTRY_ACL_LIST_DIRECTORY: i32 = 8;
pub const ARCHIVE_ENTRY_ACL_WRITE_DATA: i32 = 16;
pub const ARCHIVE_ENTRY_ACL_ADD_FILE: i32 = 16;
pub const ARCHIVE_ENTRY_ACL_APPEND_DATA: i32 = 32;
pub const ARCHIVE_ENTRY_ACL_ADD_SUBDIRECTORY: i32 = 32;
pub const ARCHIVE_ENTRY_ACL_READ_NAMED_ATTRS: i32 = 64;
pub const ARCHIVE_ENTRY_ACL_WRITE_NAMED_ATTRS: i32 = 128;
pub const ARCHIVE_ENTRY_ACL_DELETE_CHILD: i32 = 256;
pub const ARCHIVE_ENTRY_ACL_READ_ATTRIBUTES: i32 = 512;
pub const ARCHIVE_ENTRY_ACL_WRITE_ATTRIBUTES: i32 = 1024;
pub const ARCHIVE_ENTRY_ACL_DELETE: i32 = 2048;
pub const ARCHIVE_ENTRY_ACL_READ_ACL: i32 = 4096;
pub const ARCHIVE_ENTRY_ACL_WRITE_ACL: i32 = 8192;
pub const ARCHIVE_ENTRY_ACL_WRITE_OWNER: i32 = 16384;
pub const ARCHIVE_ENTRY_ACL_SYNCHRONIZE: i32 = 32768;
pub const ARCHIVE_ENTRY_ACL_PERMS_POSIX1E: i32 = 7;
pub const ARCHIVE_ENTRY_ACL_PERMS_NFS4: i32 = 65529;
pub const ARCHIVE_ENTRY_ACL_ENTRY_INHERITED: i32 = 16777216;
pub const ARCHIVE_ENTRY_ACL_ENTRY_FILE_INHERIT: i32 = 33554432;
pub const ARCHIVE_ENTRY_ACL_ENTRY_DIRECTORY_INHERIT: i32 = 67108864;
pub const ARCHIVE_ENTRY_ACL_ENTRY_NO_PROPAGATE_INHERIT: i32 = 134217728;
pub const ARCHIVE_ENTRY_ACL_ENTRY_INHERIT_ONLY: i32 = 268435456;
pub const ARCHIVE_ENTRY_ACL_ENTRY_SUCCESSFUL_ACCESS: i32 = 536870912;
pub const ARCHIVE_ENTRY_ACL_ENTRY_FAILED_ACCESS: i32 = 1073741824;
pub const ARCHIVE_ENTRY_ACL_INHERITANCE_NFS4: i32 = 2130706432;
pub const ARCHIVE_ENTRY_ACL_TYPE_ACCESS: i32 = 256;
pub const ARCHIVE_ENTRY_ACL_TYPE_DEFAULT: i32 = 512;
pub const ARCHIVE_ENTRY_ACL_TYPE_ALLOW: i32 = 1024;
pub const ARCHIVE_ENTRY_ACL_TYPE_DENY: i32 = 2048;
pub const ARCHIVE_ENTRY_ACL_TYPE_AUDIT: i32 = 4096;
pub const ARCHIVE_ENTRY_ACL_TYPE_ALARM: i32 = 8192;
pub const ARCHIVE_ENTRY_ACL_TYPE_POSIX1E: i32 = 768;
pub const ARCHIVE_ENTRY_ACL_TYPE_NFS4: i32 = 15360;
pub const ARCHIVE_ENTRY_ACL_USER: i32 = 10001;
pub const ARCHIVE_ENTRY_ACL_USER_OBJ: i32 = 10002;
pub const ARCHIVE_ENTRY_ACL_GROUP: i32 = 10003;
pub const ARCHIVE_ENTRY_ACL_GROUP_OBJ: i32 = 10004;
pub const ARCHIVE_ENTRY_ACL_MASK: i32 = 10005;
pub const ARCHIVE_ENTRY_ACL_OTHER: i32 = 10006;
pub const ARCHIVE_ENTRY_ACL_EVERYONE: i32 = 10107;
pub const ARCHIVE_ENTRY_ACL_STYLE_EXTRA_ID: i32 = 1;
pub const ARCHIVE_ENTRY_ACL_STYLE_MARK_DEFAULT: i32 = 2;
pub const ARCHIVE_ENTRY_ACL_STYLE_SOLARIS: i32 = 4;
pub const ARCHIVE_ENTRY_ACL_STYLE_SEPARATOR_COMMA: i32 = 8;
pub const ARCHIVE_ENTRY_ACL_STYLE_COMPACT: i32 = 16;
pub type la_int64_t = i64;
pub type la_uint64_t = u64;
pub type la_ssize_t = isize;
#[repr(C)]
#[derive(Debug)]
pub struct archive {
    _unused: [u8; 0],
}
#[repr(C)]
#[derive(Debug)]
pub struct archive_entry {
    _unused: [u8; 0],
}
pub type archive_read_callback = ::std::option::Option<
    unsafe extern "C" fn(
        arg1: *mut archive,
        _client_data: *mut ::std::os::raw::c_void,
        _buffer: *mut *const ::std::os::raw::c_void,
    ) -> la_ssize_t,
>;
pub type archive_skip_callback = ::std::option::Option<
    unsafe extern "C" fn(
        arg1: *mut archive,
        _client_data: *mut ::std::os::raw::c_void,
        request: la_int64_t,
    ) -> la_int64_t,
>;
pub type archive_seek_callback = ::std::option::Option<
    unsafe extern "C" fn(
        arg1: *mut archive,
        _client_data: *mut ::std::os::raw::c_void,
        offset: la_int64_t,
        whence: ::std::os::raw::c_int,
    ) -> la_int64_t,
>;
pub type archive_write_callback = ::std::option::Option<
    unsafe extern "C" fn(
        arg1: *mut archive,
        _client_data: *mut ::std::os::raw::c_void,
        _buffer: *const ::std::os::raw::c_void,
        _length: usize,
    ) -> la_ssize_t,
>;
pub type archive_open_callback = ::std::option::Option<
    unsafe extern "C" fn(
        arg1: *mut archive,
        _client_data: *mut ::std::os::raw::c_void,
    ) -> ::std::os::raw::c_int,
>;
pub type archive_close_callback = ::std::option::Option<
    unsafe extern "C" fn(
        arg1: *mut archive,
        _client_data: *mut ::std::os::raw::c_void,
    ) -> ::std::os::raw::c_int,
>;
pub type archive_free_callback = ::std::option::Option<
    unsafe extern "C" fn(
        arg1: *mut archive,
        _client_data: *mut ::std::os::raw::c_void,
    ) -> ::std::os::raw::c_int,
>;
pub type archive_switch_callback = ::std::option::Option<
    unsafe extern "C" fn(
        arg1: *mut archive,
        _client_data1: *mut ::std::os::raw::c_void,
        _client_data2: *mut ::std::os::raw::c_void,
    ) -> ::std::os::raw::c_int,
>;
pub type archive_passphrase_callback = ::std::option::Option<
    unsafe extern "C" fn(
        arg1: *mut archive,
        _client_data: *mut ::std::os::raw::c_void,
    ) -> *const ::std::os::raw::c_char,
>;
unsafe extern "C" {
    pub fn archive_read_new() -> *mut archive;
}
unsafe extern "C" {
    pub fn archive_read_support_filter_bzip2(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_support_filter_compress(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_support_filter_gzip(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_support_filter_lz4(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_support_filter_lzip(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_support_filter_lzma(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_support_filter_rpm(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_support_filter_uu(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_support_filter_xz(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_support_filter_zstd(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_support_format_7zip(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_support_format_ar(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_support_format_cab(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_support_format_cpio(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_support_format_empty(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_support_format_iso9660(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_support_format_lha(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_support_format_mtree(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_support_format_rar(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_support_format_rar5(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_support_format_tar(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_support_format_warc(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_support_format_zip(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_set_format(
        arg1: *mut archive,
        arg2: ::std::os::raw::c_int,
    ) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_set_seek_callback(
        arg1: *mut archive,
        arg2: archive_seek_callback,
    ) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_open2(
        arg1: *mut archive,
        _client_data: *mut ::std::os::raw::c_void,
        arg2: archive_open_callback,
        arg3: archive_read_callback,
        arg4: archive_skip_callback,
        arg5: archive_close_callback,
    ) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_open_filename(
        arg1: *mut archive,
        _filename: *const ::std::os::raw::c_char,
        _block_size: usize,
    ) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_next_header(
        arg1: *mut archive,
        arg2: *mut *mut archive_entry,
    ) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_header_position(arg1: *mut archive) -> la_int64_t;
}
unsafe extern "C" {
    pub fn archive_read_data(
        arg1: *mut archive,
        arg2: *mut ::std::os::raw::c_void,
        arg3: usize,
    ) -> la_ssize_t;
}
unsafe extern "C" {
    pub fn archive_seek_data(
        arg1: *mut archive,
        arg2: la_int64_t,
        arg3: ::std::os::raw::c_int,
    ) -> la_int64_t;
}
unsafe extern "C" {
    pub fn archive_read_close(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_read_free(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_write_new() -> *mut archive;
}
unsafe extern "C" {
    pub fn archive_write_set_bytes_in_last_block(
        arg1: *mut archive,
        bytes_in_last_block: ::std::os::raw::c_int,
    ) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_write_add_filter_bzip2(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_write_add_filter_gzip(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_write_add_filter_none(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_write_add_filter_xz(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_write_add_filter_zstd(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_write_set_format_7zip(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_write_set_format_7zip_progress_callback(
        arg1: *mut archive,
        _progress_func: ::std::option::Option<
            unsafe extern "C" fn(arg1: *mut ::std::os::raw::c_void, arg2: la_uint64_t),
        >,
        _user_data: *mut ::std::os::raw::c_void,
    ) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_write_set_format_7zip_size_hint(
        arg1: *mut archive,
        _uncompressed_bytes: la_uint64_t,
    ) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_write_set_format_pax_restricted(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_write_set_format_raw(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_write_set_format_zip(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_write_open(
        arg1: *mut archive,
        arg2: *mut ::std::os::raw::c_void,
        arg3: archive_open_callback,
        arg4: archive_write_callback,
        arg5: archive_close_callback,
    ) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_write_open_filename(
        arg1: *mut archive,
        _file: *const ::std::os::raw::c_char,
    ) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_write_header(
        arg1: *mut archive,
        arg2: *mut archive_entry,
    ) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_write_data(
        arg1: *mut archive,
        arg2: *const ::std::os::raw::c_void,
        arg3: usize,
    ) -> la_ssize_t;
}
unsafe extern "C" {
    pub fn archive_write_finish_entry(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_write_close(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_write_fail(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_write_free(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_write_set_format_option(
        _a: *mut archive,
        m: *const ::std::os::raw::c_char,
        o: *const ::std::os::raw::c_char,
        v: *const ::std::os::raw::c_char,
    ) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_write_set_filter_option(
        _a: *mut archive,
        m: *const ::std::os::raw::c_char,
        o: *const ::std::os::raw::c_char,
        v: *const ::std::os::raw::c_char,
    ) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_free(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_filter_bytes(arg1: *mut archive, arg2: ::std::os::raw::c_int) -> la_int64_t;
}
unsafe extern "C" {
    pub fn archive_filter_code(
        arg1: *mut archive,
        arg2: ::std::os::raw::c_int,
    ) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_errno(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_error_string(arg1: *mut archive) -> *const ::std::os::raw::c_char;
}
unsafe extern "C" {
    pub fn archive_format(arg1: *mut archive) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_set_error(
        arg1: *mut archive,
        _err: ::std::os::raw::c_int,
        fmt: *const ::std::os::raw::c_char,
        ...
    );
}
unsafe extern "C" {
    pub fn archive_entry_free(arg1: *mut archive_entry);
}
unsafe extern "C" {
    pub fn archive_entry_new2(arg1: *mut archive) -> *mut archive_entry;
}
unsafe extern "C" {
    pub fn archive_entry_filetype(arg1: *mut archive_entry) -> mode_t;
}
unsafe extern "C" {
    pub fn archive_entry_pathname(arg1: *mut archive_entry) -> *const ::std::os::raw::c_char;
}
unsafe extern "C" {
    pub fn archive_entry_pathname_utf8(arg1: *mut archive_entry) -> *const ::std::os::raw::c_char;
}
unsafe extern "C" {
    pub fn archive_entry_size(arg1: *mut archive_entry) -> la_int64_t;
}
unsafe extern "C" {
    pub fn archive_entry_size_is_set(arg1: *mut archive_entry) -> ::std::os::raw::c_int;
}
unsafe extern "C" {
    pub fn archive_entry_set_filetype(arg1: *mut archive_entry, arg2: ::std::os::raw::c_uint);
}
unsafe extern "C" {
    pub fn archive_entry_set_pathname(
        arg1: *mut archive_entry,
        arg2: *const ::std::os::raw::c_char,
    );
}
unsafe extern "C" {
    pub fn archive_entry_set_pathname_utf8(
        arg1: *mut archive_entry,
        arg2: *const ::std::os::raw::c_char,
    );
}
unsafe extern "C" {
    pub fn archive_entry_set_perm(arg1: *mut archive_entry, arg2: mode_t);
}
unsafe extern "C" {
    pub fn archive_entry_set_size(arg1: *mut archive_entry, arg2: la_int64_t);
}
#[repr(C)]
#[derive(Debug)]
pub struct archive_acl {
    _unused: [u8; 0],
}
#[repr(C)]
#[derive(Debug)]
pub struct archive_entry_linkresolver {
    _unused: [u8; 0],
}
