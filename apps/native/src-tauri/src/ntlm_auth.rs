use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use reqwest::header::HeaderMap;
use serde::Deserialize;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

static NTLM_NONCE_SEQ: AtomicU64 = AtomicU64::new(1);

const NTLMSSP_SIGNATURE: &[u8; 8] = b"NTLMSSP\0";

// Negotiate flags (MS-NLMP 2.2.2.5)
const NTLMSSP_NEGOTIATE_UNICODE: u32 = 0x0000_0001;
const NTLMSSP_REQUEST_TARGET: u32 = 0x0000_0004;
const NTLMSSP_NEGOTIATE_NTLM: u32 = 0x0000_0200;
const NTLMSSP_NEGOTIATE_OEM_DOMAIN_SUPPLIED: u32 = 0x0000_1000;
const NTLMSSP_NEGOTIATE_OEM_WORKSTATION_SUPPLIED: u32 = 0x0000_2000;
const NTLMSSP_NEGOTIATE_ALWAYS_SIGN: u32 = 0x0000_8000;
const NTLMSSP_NEGOTIATE_EXTENDED_SESSIONSECURITY: u32 = 0x0008_0000;
const NTLMSSP_NEGOTIATE_TARGET_INFO: u32 = 0x0080_0000;

#[derive(Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct NtlmConfigInput {
    #[serde(default)]
    pub username: String,
    #[serde(default)]
    pub password: String,
    pub domain: Option<String>,
    pub workstation: Option<String>,
}

// ---------------------------------------------------------------------------
// Minimal Pure-Rust RFC 1320 MD4 & RFC 1321 MD5 / HMAC-MD5
// ---------------------------------------------------------------------------

pub fn md4_digest(input: &[u8]) -> [u8; 16] {
    let mut h0: u32 = 0x6745_2301;
    let mut h1: u32 = 0xEFCD_AB89;
    let mut h2: u32 = 0x98BA_DCFE;
    let mut h3: u32 = 0x1032_5476;

    let bit_len = (input.len() as u64).wrapping_mul(8);
    let mut msg = input.to_vec();
    msg.push(0x80);
    while (msg.len() % 64) != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bit_len.to_le_bytes());

    #[inline]
    fn f(x: u32, y: u32, z: u32) -> u32 {
        (x & y) | ((!x) & z)
    }
    #[inline]
    fn g(x: u32, y: u32, z: u32) -> u32 {
        (x & y) | (x & z) | (y & z)
    }
    #[inline]
    fn h(x: u32, y: u32, z: u32) -> u32 {
        x ^ y ^ z
    }

    for chunk in msg.chunks_exact(64) {
        let mut x = [0u32; 16];
        for (i, w) in x.iter_mut().enumerate() {
            let off = i * 4;
            *w = u32::from_le_bytes([chunk[off], chunk[off + 1], chunk[off + 2], chunk[off + 3]]);
        }

        let (mut a, mut b, mut c, mut d) = (h0, h1, h2, h3);

        // Round 1
        for (i, &k) in [0usize, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]
            .iter()
            .enumerate()
        {
            let s = [3u32, 7, 11, 19][i % 4];
            let next = a.wrapping_add(f(b, c, d)).wrapping_add(x[k]).rotate_left(s);
            a = d;
            d = c;
            c = b;
            b = next;
        }
        // Round 2
        for (i, &k) in [0usize, 4, 8, 12, 1, 5, 9, 13, 2, 6, 10, 14, 3, 7, 11, 15]
            .iter()
            .enumerate()
        {
            let s = [3u32, 5, 9, 13][i % 4];
            let next = a
                .wrapping_add(g(b, c, d))
                .wrapping_add(x[k])
                .wrapping_add(0x5A82_7999)
                .rotate_left(s);
            a = d;
            d = c;
            c = b;
            b = next;
        }
        // Round 3
        for (i, &k) in [0usize, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15]
            .iter()
            .enumerate()
        {
            let s = [3u32, 9, 11, 15][i % 4];
            let next = a
                .wrapping_add(h(b, c, d))
                .wrapping_add(x[k])
                .wrapping_add(0x6ED9_EBA1)
                .rotate_left(s);
            a = d;
            d = c;
            c = b;
            b = next;
        }

        h0 = h0.wrapping_add(a);
        h1 = h1.wrapping_add(b);
        h2 = h2.wrapping_add(c);
        h3 = h3.wrapping_add(d);
    }

    let mut out = [0u8; 16];
    out[0..4].copy_from_slice(&h0.to_le_bytes());
    out[4..8].copy_from_slice(&h1.to_le_bytes());
    out[8..12].copy_from_slice(&h2.to_le_bytes());
    out[12..16].copy_from_slice(&h3.to_le_bytes());
    out
}

pub fn md5_digest(input: &[u8]) -> [u8; 16] {
    const S: [u32; 64] = [
        7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5,
        9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6,
        10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
    ];
    const K: [u32; 64] = [
        0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613,
        0xfd469501, 0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193,
        0xa679438e, 0x49b40821, 0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d,
        0x02441453, 0xd8a1e681, 0xe7d3fbc8, 0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed,
        0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a, 0xfffa3942, 0x8771f681, 0x6d9d6122,
        0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70, 0x289b7ec6, 0xeaa127fa,
        0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665, 0xf4292244,
        0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
        0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb,
        0xeb86d391,
    ];

    let mut a0: u32 = 0x6745_2301;
    let mut b0: u32 = 0xefcd_ab89;
    let mut c0: u32 = 0x98ba_dcfe;
    let mut d0: u32 = 0x1032_5476;

    let bit_len = (input.len() as u64).wrapping_mul(8);
    let mut msg = input.to_vec();
    msg.push(0x80);
    while (msg.len() % 64) != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bit_len.to_le_bytes());

    for chunk in msg.chunks_exact(64) {
        let mut m = [0u32; 16];
        for (i, w) in m.iter_mut().enumerate() {
            let off = i * 4;
            *w = u32::from_le_bytes([chunk[off], chunk[off + 1], chunk[off + 2], chunk[off + 3]]);
        }
        let (mut a, mut b, mut c, mut d) = (a0, b0, c0, d0);
        for i in 0..64 {
            let (f_val, g_idx) = if i < 16 {
                ((b & c) | ((!b) & d), i)
            } else if i < 32 {
                ((d & b) | ((!d) & c), (5 * i + 1) % 16)
            } else if i < 48 {
                (b ^ c ^ d, (3 * i + 5) % 16)
            } else {
                (c ^ (b | (!d)), (7 * i) % 16)
            };
            let temp = d;
            d = c;
            c = b;
            let sum = a
                .wrapping_add(f_val)
                .wrapping_add(K[i])
                .wrapping_add(m[g_idx]);
            b = b.wrapping_add(sum.rotate_left(S[i]));
            a = temp;
        }
        a0 = a0.wrapping_add(a);
        b0 = b0.wrapping_add(b);
        c0 = c0.wrapping_add(c);
        d0 = d0.wrapping_add(d);
    }

    let mut out = [0u8; 16];
    out[0..4].copy_from_slice(&a0.to_le_bytes());
    out[4..8].copy_from_slice(&b0.to_le_bytes());
    out[8..12].copy_from_slice(&c0.to_le_bytes());
    out[12..16].copy_from_slice(&d0.to_le_bytes());
    out
}

pub fn hmac_md5(key: &[u8], data: &[u8]) -> [u8; 16] {
    let mut k_block = [0u8; 64];
    if key.len() > 64 {
        let hashed = md5_digest(key);
        k_block[..16].copy_from_slice(&hashed);
    } else {
        k_block[..key.len()].copy_from_slice(key);
    }

    let mut inner = Vec::with_capacity(64 + data.len());
    for b in k_block {
        inner.push(b ^ 0x36);
    }
    inner.extend_from_slice(data);
    let inner_hash = md5_digest(&inner);

    let mut outer = Vec::with_capacity(64 + 16);
    for b in k_block {
        outer.push(b ^ 0x5c);
    }
    outer.extend_from_slice(&inner_hash);
    md5_digest(&outer)
}

fn to_utf16le(s: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(s.len() * 2);
    for unit in s.encode_utf16() {
        out.extend_from_slice(&unit.to_le_bytes());
    }
    out
}

fn write_sec_buf_descriptor(buf: &mut Vec<u8>, len: usize, offset: usize) {
    let l = len as u16;
    buf.extend_from_slice(&l.to_le_bytes());
    buf.extend_from_slice(&l.to_le_bytes());
    buf.extend_from_slice(&(offset as u32).to_le_bytes());
}

/// Builds an NTLMSSP Type 1 Negotiate Base64 token.
pub fn build_ntlm_type1_header(config: &NtlmConfigInput) -> String {
    let domain = config.domain.as_deref().unwrap_or("").trim().to_ascii_uppercase();
    let workstation = config
        .workstation
        .as_deref()
        .unwrap_or("")
        .trim()
        .to_ascii_uppercase();

    let mut flags = NTLMSSP_NEGOTIATE_UNICODE
        | NTLMSSP_REQUEST_TARGET
        | NTLMSSP_NEGOTIATE_NTLM
        | NTLMSSP_NEGOTIATE_ALWAYS_SIGN
        | NTLMSSP_NEGOTIATE_EXTENDED_SESSIONSECURITY;

    let domain_bytes = if !domain.is_empty() {
        flags |= NTLMSSP_NEGOTIATE_OEM_DOMAIN_SUPPLIED;
        domain.as_bytes().to_vec()
    } else {
        Vec::new()
    };
    let workstation_bytes = if !workstation.is_empty() {
        flags |= NTLMSSP_NEGOTIATE_OEM_WORKSTATION_SUPPLIED;
        workstation.as_bytes().to_vec()
    } else {
        Vec::new()
    };

    let header_len = 32usize;
    let domain_offset = header_len;
    let workstation_offset = domain_offset + domain_bytes.len();

    let mut msg = Vec::with_capacity(header_len + domain_bytes.len() + workstation_bytes.len());
    msg.extend_from_slice(NTLMSSP_SIGNATURE);
    msg.extend_from_slice(&1u32.to_le_bytes());
    msg.extend_from_slice(&flags.to_le_bytes());
    write_sec_buf_descriptor(&mut msg, domain_bytes.len(), if domain_bytes.is_empty() { 0 } else { domain_offset });
    write_sec_buf_descriptor(
        &mut msg,
        workstation_bytes.len(),
        if workstation_bytes.is_empty() { 0 } else { workstation_offset },
    );
    msg.extend_from_slice(&domain_bytes);
    msg.extend_from_slice(&workstation_bytes);

    format!("NTLM {}", BASE64.encode(msg))
}

#[derive(Debug, Clone)]
pub struct NtlmChallenge {
    #[allow(dead_code)]
    pub flags: u32,
    pub server_challenge: [u8; 8],
    pub target_info: Vec<u8>,
}

fn read_sec_buf(bytes: &[u8], desc_offset: usize) -> Option<&[u8]> {
    if desc_offset + 8 > bytes.len() {
        return None;
    }
    let len = u16::from_le_bytes([bytes[desc_offset], bytes[desc_offset + 1]]) as usize;
    let offset = u32::from_le_bytes([
        bytes[desc_offset + 4],
        bytes[desc_offset + 5],
        bytes[desc_offset + 6],
        bytes[desc_offset + 7],
    ]) as usize;
    if len == 0 {
        return Some(&[]);
    }
    if offset.checked_add(len).is_some_and(|end| end <= bytes.len()) {
        Some(&bytes[offset..offset + len])
    } else {
        None
    }
}

pub fn parse_ntlm_type2_bytes(bytes: &[u8]) -> Result<NtlmChallenge, String> {
    if bytes.len() < 32 || &bytes[0..8] != NTLMSSP_SIGNATURE {
        return Err("Invalid NTLMSSP Type 2 challenge header.".to_string());
    }
    let msg_type = u32::from_le_bytes([bytes[8], bytes[9], bytes[10], bytes[11]]);
    if msg_type != 2 {
        return Err(format!("Expected NTLM Type 2 challenge, got message type {msg_type}."));
    }
    let flags = u32::from_le_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
    let mut server_challenge = [0u8; 8];
    server_challenge.copy_from_slice(&bytes[24..32]);

    let target_info = if (flags & NTLMSSP_NEGOTIATE_TARGET_INFO) != 0 && bytes.len() >= 48 {
        read_sec_buf(bytes, 40).unwrap_or(&[]).to_vec()
    } else {
        Vec::new()
    };

    Ok(NtlmChallenge {
        flags,
        server_challenge,
        target_info,
    })
}

pub fn extract_ntlm_type2_from_headers(headers: &HeaderMap) -> Result<Option<Vec<u8>>, String> {
    for hv in headers.get_all(reqwest::header::WWW_AUTHENTICATE) {
        let Ok(raw) = hv.to_str() else {
            continue;
        };
        for part in raw.split(',') {
            let trimmed = part.trim();
            if trimmed.len() > 5 && trimmed[..5].eq_ignore_ascii_case("ntlm ") {
                let b64 = trimmed[5..].trim();
                let decoded = BASE64
                    .decode(b64.as_bytes())
                    .map_err(|_| "Invalid Base64 NTLM Type 2 challenge from server.".to_string())?;
                return Ok(Some(decoded));
            }
        }
    }
    Ok(None)
}

fn find_av_timestamp(target_info: &[u8]) -> Option<[u8; 8]> {
    let mut idx = 0usize;
    while idx + 4 <= target_info.len() {
        let av_id = u16::from_le_bytes([target_info[idx], target_info[idx + 1]]);
        let av_len = u16::from_le_bytes([target_info[idx + 2], target_info[idx + 3]]) as usize;
        idx += 4;
        if av_id == 0 {
            break;
        }
        if idx + av_len > target_info.len() {
            break;
        }
        if av_id == 7 && av_len == 8 {
            let mut ts = [0u8; 8];
            ts.copy_from_slice(&target_info[idx..idx + 8]);
            return Some(ts);
        }
        idx += av_len;
    }
    None
}

fn current_windows_filetime_le() -> [u8; 8] {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let filetime = secs.saturating_add(11_644_473_600).saturating_mul(10_000_000);
    filetime.to_le_bytes()
}

fn generate_client_challenge() -> [u8; 8] {
    let seq = NTLM_NONCE_SEQ.fetch_add(1, Ordering::Relaxed);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .subsec_nanos() as u64;
    let mixed = nanos.wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ seq.rotate_left(17);
    mixed.to_le_bytes()
}

/// Builds an NTLMSSP Type 3 Authenticate (NTLMv2) Authorization header.
pub fn build_ntlm_type3_header_with_nonce(
    config: &NtlmConfigInput,
    challenge: &NtlmChallenge,
    client_challenge: [u8; 8],
    timestamp_override: Option<[u8; 8]>,
) -> String {
    let domain = config.domain.as_deref().unwrap_or("").trim();
    let workstation = config.workstation.as_deref().unwrap_or("").trim();
    let user = config.username.trim();

    let nt_hash = md4_digest(&to_utf16le(&config.password));
    let identity_str = format!("{}{}", user.to_uppercase(), domain);
    let response_key_nt = hmac_md5(&nt_hash, &to_utf16le(&identity_str));

    let timestamp = timestamp_override
        .or_else(|| find_av_timestamp(&challenge.target_info))
        .unwrap_or_else(current_windows_filetime_le);

    // NTLMv2_CLIENT_CHALLENGE blob
    let mut temp = Vec::with_capacity(32 + challenge.target_info.len() + 8);
    temp.push(0x01); // RespType
    temp.push(0x01); // HiRespType
    temp.extend_from_slice(&0u16.to_le_bytes()); // Reserved1
    temp.extend_from_slice(&0u32.to_le_bytes()); // Reserved2
    temp.extend_from_slice(&timestamp);
    temp.extend_from_slice(&client_challenge);
    temp.extend_from_slice(&0u32.to_le_bytes()); // Reserved3
    if challenge.target_info.is_empty() {
        temp.extend_from_slice(&0u32.to_le_bytes()); // MsvAvEOL (id=0, len=0)
    } else {
        temp.extend_from_slice(&challenge.target_info);
    }
    temp.extend_from_slice(&0u32.to_le_bytes());

    let mut nt_proof_input = Vec::with_capacity(8 + temp.len());
    nt_proof_input.extend_from_slice(&challenge.server_challenge);
    nt_proof_input.extend_from_slice(&temp);
    let nt_proof = hmac_md5(&response_key_nt, &nt_proof_input);

    let mut nt_challenge_resp = Vec::with_capacity(16 + temp.len());
    nt_challenge_resp.extend_from_slice(&nt_proof);
    nt_challenge_resp.extend_from_slice(&temp);

    let mut lm_input = [0u8; 16];
    lm_input[0..8].copy_from_slice(&challenge.server_challenge);
    lm_input[8..16].copy_from_slice(&client_challenge);
    let lm_hash = hmac_md5(&response_key_nt, &lm_input);
    let mut lm_challenge_resp = Vec::with_capacity(24);
    lm_challenge_resp.extend_from_slice(&lm_hash);
    lm_challenge_resp.extend_from_slice(&client_challenge);

    let domain_utf16 = to_utf16le(domain);
    let user_utf16 = to_utf16le(user);
    let workstation_utf16 = to_utf16le(workstation);

    let flags = NTLMSSP_NEGOTIATE_UNICODE
        | NTLMSSP_NEGOTIATE_NTLM
        | NTLMSSP_NEGOTIATE_ALWAYS_SIGN
        | NTLMSSP_NEGOTIATE_EXTENDED_SESSIONSECURITY
        | (if challenge.target_info.is_empty() { 0 } else { NTLMSSP_NEGOTIATE_TARGET_INFO });

    let header_len = 64usize;
    let domain_off = header_len;
    let user_off = domain_off + domain_utf16.len();
    let workstation_off = user_off + user_utf16.len();
    let lm_off = workstation_off + workstation_utf16.len();
    let nt_off = lm_off + lm_challenge_resp.len();

    let mut msg = Vec::with_capacity(nt_off + nt_challenge_resp.len());
    msg.extend_from_slice(NTLMSSP_SIGNATURE);
    msg.extend_from_slice(&3u32.to_le_bytes());
    write_sec_buf_descriptor(&mut msg, lm_challenge_resp.len(), lm_off);
    write_sec_buf_descriptor(&mut msg, nt_challenge_resp.len(), nt_off);
    write_sec_buf_descriptor(&mut msg, domain_utf16.len(), domain_off);
    write_sec_buf_descriptor(&mut msg, user_utf16.len(), user_off);
    write_sec_buf_descriptor(&mut msg, workstation_utf16.len(), workstation_off);
    write_sec_buf_descriptor(&mut msg, 0, nt_off + nt_challenge_resp.len());
    msg.extend_from_slice(&flags.to_le_bytes());
    msg.extend_from_slice(&domain_utf16);
    msg.extend_from_slice(&user_utf16);
    msg.extend_from_slice(&workstation_utf16);
    msg.extend_from_slice(&lm_challenge_resp);
    msg.extend_from_slice(&nt_challenge_resp);

    format!("NTLM {}", BASE64.encode(msg))
}

pub fn build_ntlm_type3_header(config: &NtlmConfigInput, challenge: &NtlmChallenge) -> String {
    build_ntlm_type3_header_with_nonce(config, challenge, generate_client_challenge(), None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn md4_matches_rfc1320_vectors() {
        assert_eq!(
            hex::encode(md4_digest(b"")),
            "31d6cfe0d16ae931b73c59d7e0c089c0"
        );
        assert_eq!(
            hex::encode(md4_digest(b"abc")),
            "a448017aaf21d8525fc10ae87aa6729d"
        );
        assert_eq!(
            hex::encode(md4_digest(b"message digest")),
            "d9130a8164549fe818874806e1c7014b"
        );
    }

    #[test]
    fn hmac_md5_matches_rfc2202_vector_1() {
        let key = [0x0bu8; 16];
        assert_eq!(
            hex::encode(hmac_md5(&key, b"Hi There")),
            "9294727a3638bb1c13f48ef8158bfc9d"
        );
    }

    #[test]
    fn ntlmv2_type1_type2_type3_roundtrip() {
        let cfg = NtlmConfigInput {
            username: "User".to_string(),
            password: "Password".to_string(),
            domain: Some("Domain".to_string()),
            workstation: Some("CLIENT".to_string()),
        };
        let t1 = build_ntlm_type1_header(&cfg);
        assert!(t1.starts_with("NTLM TlRMTVNT"));

        // Synthetic Type 2 challenge with 8-byte server challenge
        let mut type2 = vec![0u8; 48];
        type2[0..8].copy_from_slice(NTLMSSP_SIGNATURE);
        type2[8..12].copy_from_slice(&2u32.to_le_bytes());
        type2[20..24].copy_from_slice(&(NTLMSSP_NEGOTIATE_UNICODE | NTLMSSP_NEGOTIATE_NTLM).to_le_bytes());
        type2[24..32].copy_from_slice(&[0x01, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xef]);

        let parsed = parse_ntlm_type2_bytes(&type2).expect("parse type2");
        let t3 = build_ntlm_type3_header_with_nonce(
            &cfg,
            &parsed,
            [0xaa; 8],
            Some([0x11; 8]),
        );
        assert!(t3.starts_with("NTLM TlRMTVNTUAAD"));
        let decoded = BASE64
            .decode(t3.trim_start_matches("NTLM ").as_bytes())
            .expect("decode type3");
        assert_eq!(&decoded[0..8], NTLMSSP_SIGNATURE);
        assert_eq!(u32::from_le_bytes([decoded[8], decoded[9], decoded[10], decoded[11]]), 3);
    }
}
