//! Preset and global data travel as two 4-bit halves per byte, followed by a two-nibble
//! checksum: the 8-bit sum of all the nibbles.

pub fn pack(bytes: &[u8]) -> Vec<u8> {
    bytes.iter().flat_map(|b| [b >> 4, b & 0x0F]).collect()
}

pub fn checksum(nibbles: &[u8]) -> u8 {
    nibbles.iter().fold(0u8, |sum, n| sum.wrapping_add(*n))
}

/// Data followed by its checksum, ready to send.
pub fn seal(bytes: &[u8]) -> Vec<u8> {
    let mut out = pack(bytes);
    let sum = checksum(&out);
    out.extend_from_slice(&[sum >> 4, sum & 0x0F]);
    out
}

/// Checks the trailing checksum and returns the bytes. `None` if anything is off.
pub fn open(sealed: &[u8]) -> Option<Vec<u8>> {
    if sealed.len() < 2 || sealed.len() % 2 != 0 || sealed.iter().any(|n| *n > 0x0F) {
        return None;
    }
    let (body, sum) = sealed.split_at(sealed.len() - 2);
    if checksum(body) != (sum[0] << 4 | sum[1]) {
        return None;
    }
    Some(body.chunks(2).map(|p| p[0] << 4 | p[1]).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seal_and_open() {
        let data = [0u8, 1, 0x7F, 0x80, 0xFF, 99];
        let sealed = seal(&data);
        assert_eq!(sealed.len(), data.len() * 2 + 2);
        assert!(sealed.iter().all(|n| *n <= 0x0F));
        assert_eq!(open(&sealed).unwrap(), data);
    }

    #[test]
    fn damaged_data_is_refused() {
        let mut sealed = seal(&[1, 2, 3]);
        sealed[1] ^= 1;
        assert_eq!(open(&sealed), None);
        assert_eq!(open(&[1]), None);
        assert_eq!(open(&[0x10, 0, 0, 0]), None);
    }
}
