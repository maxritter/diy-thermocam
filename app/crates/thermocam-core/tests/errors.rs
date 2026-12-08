use std::cell::Cell;
use std::collections::VecDeque;
use std::io;
use std::time::Duration;

use thermocam_core::flasher::{
    classify_hid_open_error, run_flash_update, FlashError, FlashEvent, FlashFailureKind,
    FlashOptions, FlashUpdateOptions, MockHalfKayDevice,
};
use thermocam_core::protocol::codec::HelloResp;
use thermocam_core::protocol::parser::StreamParser;
use thermocam_core::protocol::transport::{
    connect_with_reopen, serialport_error_to_io, ConnectRetryPolicy, ProtocolClient, Transport,
};
use thermocam_core::protocol::{
    classify_connect_error, flags, ConnectError, ConnectErrorKind, MsgType, Packet, ProtocolError,
    StatusCode, PROTO_MAJOR, PROTO_MINOR,
};

fn io_err(kind: io::ErrorKind, msg: &str) -> ProtocolError {
    ProtocolError::Io(io::Error::new(kind, msg))
}

#[test]
fn connect_errors_are_classified_by_io_kind_first() {
    let permission_kind = if cfg!(windows) {
        // Windows reports a port held by another program as "Access is denied".
        ConnectErrorKind::Busy
    } else {
        ConnectErrorKind::Permission
    };
    let table: Vec<(ProtocolError, ConnectErrorKind)> = vec![
        (
            io_err(io::ErrorKind::PermissionDenied, "x"),
            permission_kind,
        ),
        (
            io_err(io::ErrorKind::ResourceBusy, "x"),
            ConnectErrorKind::Busy,
        ),
        (
            io_err(io::ErrorKind::NotFound, "x"),
            ConnectErrorKind::NotFound,
        ),
        (
            io_err(io::ErrorKind::Other, "something odd"),
            ConnectErrorKind::Other,
        ),
        (ProtocolError::Timeout(1), ConnectErrorKind::Protocol),
        (
            ProtocolError::DeviceError {
                status: 2,
                message: "unknown".into(),
            },
            ConnectErrorKind::Protocol,
        ),
        (ProtocolError::BadHeaderCrc, ConnectErrorKind::Protocol),
    ];
    for (err, want) in table {
        let text = err.to_string();
        assert_eq!(classify_connect_error(&err), want, "{text}");
    }
}

#[test]
fn connect_errors_fall_back_to_the_known_strings() {
    let table = [
        ("Permission denied", ConnectErrorKind::Permission),
        ("Device or resource busy", ConnectErrorKind::Busy),
        (
            "Unable to acquire exclusive lock on serial port",
            ConnectErrorKind::Busy,
        ),
        ("No such file or directory", ConnectErrorKind::NotFound),
    ];
    for (text, want) in table {
        let err = ProtocolError::Io(io::Error::other(text));
        assert_eq!(classify_connect_error(&err), want, "{text}");
    }
}

#[test]
fn serialport_errors_keep_their_io_kind() {
    let e = serialport::Error::new(
        serialport::ErrorKind::Io(io::ErrorKind::PermissionDenied),
        "Permission denied",
    );
    let io = serialport_error_to_io(e);
    assert_eq!(io.kind(), io::ErrorKind::PermissionDenied);
    assert_eq!(io.to_string(), "Permission denied");

    let busy = serialport::Error::new(serialport::ErrorKind::NoDevice, "Device or resource busy");
    let err = ProtocolError::Io(serialport_error_to_io(busy));
    assert_eq!(classify_connect_error(&err), ConnectErrorKind::Busy);
}

#[test]
fn connect_error_serialises_as_kind_and_detail() {
    let err = ConnectError::from(&io_err(
        io::ErrorKind::NotFound,
        "No such file or directory",
    ));
    let json = serde_json::to_value(&err).unwrap();
    assert_eq!(json["kind"], "not_found");
    assert!(json["detail"].as_str().unwrap().contains("No such file"));
}

/// Intel HEX record with checksum.
fn record(kind: u8, addr: u16, data: &[u8]) -> String {
    let mut bytes = vec![data.len() as u8, (addr >> 8) as u8, addr as u8, kind];
    bytes.extend_from_slice(data);
    let sum: u8 = bytes.iter().fold(0u8, |a, b| a.wrapping_add(*b));
    bytes.push(sum.wrapping_neg());
    let hex: String = bytes.iter().map(|b| format!("{b:02X}")).collect();
    format!(":{hex}\n")
}

/// A valid three-block Teensy 4.1 image.
fn three_block_hex() -> String {
    let mut s = record(0x04, 0, &[0x60, 0x00]);
    let mut first = b"FCFB".to_vec();
    first.extend_from_slice(&[0u8; 12]);
    s += &record(0x00, 0x0000, &first);
    s += &record(0x00, 0x0400, &[0xAA; 16]);
    s += &record(0x00, 0x0800, &[0xBB; 16]);
    s += &record(0x01, 0, &[]);
    s
}

fn fast_options() -> FlashUpdateOptions {
    FlashUpdateOptions {
        wait_timeout: Duration::from_millis(40),
        poll_interval: Duration::from_millis(5),
        flash: FlashOptions {
            max_attempts: 2,
            first_block_retry_delay: Duration::ZERO,
            block_retry_delay: Duration::ZERO,
            first_block_extra_attempts: 0,
        },
    }
}

fn stages(events: &[FlashEvent]) -> Vec<String> {
    events
        .iter()
        .map(|e| {
            serde_json::to_value(e).unwrap()["stage"]
                .as_str()
                .unwrap()
                .to_string()
        })
        .collect()
}

#[test]
fn a_successful_update_reports_every_stage() {
    let hex = three_block_hex();
    let mut events = Vec::new();
    let mut device = Some(MockHalfKayDevice::default());
    let sha = run_flash_update(
        &hex,
        None,
        fast_options(),
        || {},
        || device.take().ok_or(FlashError::DeviceNotFound),
        |e| events.push(e),
    )
    .unwrap();
    assert_eq!(sha.len(), 64);
    assert_eq!(
        stages(&events),
        [
            "verified",
            "waiting_bootloader",
            "flashing",
            "flashing",
            "flashing",
            "rebooted"
        ]
    );
}

#[test]
fn a_write_failing_mid_way_reports_error_write() {
    let hex = three_block_hex();
    let mut events = Vec::new();
    let mut dev = MockHalfKayDevice::default();
    dev.fail_block_attempts.insert(1, 100);
    let mut device = Some(dev);
    let err = run_flash_update(
        &hex,
        None,
        fast_options(),
        || {},
        || device.take().ok_or(FlashError::DeviceNotFound),
        |e| events.push(e),
    )
    .unwrap_err();
    assert_eq!(err.kind, FlashFailureKind::Write);
    assert_eq!(
        stages(&events),
        ["verified", "waiting_bootloader", "flashing", "error"]
    );
    let last = serde_json::to_value(events.last().unwrap()).unwrap();
    assert_eq!(last["kind"], "write");
    assert!(last["detail"].as_str().unwrap().contains("block 1"));
}

#[test]
fn a_device_that_never_appears_reports_waiting_timeout_then_rejects() {
    let hex = three_block_hex();
    let mut events = Vec::new();
    let err = run_flash_update(
        &hex,
        None,
        fast_options(),
        || {},
        || Err::<MockHalfKayDevice, _>(FlashError::DeviceNotFound),
        |e| events.push(e),
    )
    .unwrap_err();
    assert_eq!(err.kind, FlashFailureKind::NotFound);
    assert_eq!(
        stages(&events),
        ["verified", "waiting_bootloader", "waiting_timeout", "error"]
    );
    assert_eq!(serde_json::to_value(&err).unwrap()["kind"], "not_found");
}

#[test]
fn a_hid_permission_error_is_reported_as_permission() {
    let hex = three_block_hex();
    let mut events = Vec::new();
    let opened = Cell::new(0);
    let err = run_flash_update(
        &hex,
        None,
        fast_options(),
        || {},
        || {
            opened.set(opened.get() + 1);
            Err::<MockHalfKayDevice, _>(classify_hid_open_error(
                "Failed to open a device with path '/dev/hidraw3': Permission denied",
            ))
        },
        |e| events.push(e),
    )
    .unwrap_err();
    assert_eq!(err.kind, FlashFailureKind::Permission);
    // udev may fix the node's permissions a moment after it appears, so it is retried
    // until the wait ends; the device did appear, so this is not a "hasn't switched" timeout.
    assert!(opened.get() > 1);
    assert_eq!(stages(&events), ["verified", "waiting_bootloader", "error"]);
}

#[test]
fn hid_open_errors_are_classified() {
    assert!(matches!(
        classify_hid_open_error("hidapi error: Permission denied"),
        FlashError::PermissionDenied(_)
    ));
    assert!(matches!(
        classify_hid_open_error("Access is denied."),
        FlashError::PermissionDenied(_)
    ));
    assert!(matches!(
        classify_hid_open_error("hidapi error: unable to open device"),
        FlashError::DeviceNotFound
    ));
}

#[test]
fn a_text_file_or_wrong_sha_is_refused_before_any_write() {
    for (text, sha) in [
        ("This is a README, not firmware.\n".to_string(), None),
        (three_block_hex(), Some("00".repeat(32))),
    ] {
        let mut events = Vec::new();
        let opened = Cell::new(false);
        let waited = Cell::new(false);
        let err = run_flash_update(
            &text,
            sha.as_deref(),
            fast_options(),
            || waited.set(true),
            || {
                opened.set(true);
                Err::<MockHalfKayDevice, _>(FlashError::DeviceNotFound)
            },
            |e| events.push(e),
        )
        .unwrap_err();
        assert_eq!(err.kind, FlashFailureKind::BadFile);
        assert!(!opened.get() && !waited.get(), "nothing was touched");
        assert_eq!(stages(&events), ["error"]);
    }
}

fn sample_hello_resp(fw_version: u16) -> HelloResp {
    HelloResp {
        proto_major: PROTO_MAJOR,
        proto_minor: PROTO_MINOR,
        fw_version,
        fw_build_str: format!("4.0.{}", fw_version % 10),
        hw_version: 3,
        lepton_type: 1,
        sensor_w: 160,
        sensor_h: 120,
        display_w: 320,
        display_h: 240,
        diagnostic_mask: 0xFF,
        teensy_uid: 0x1122_3344_5566_7788,
        capabilities: 0x03FF,
        max_chunk_size: 8192,
        heartbeat_timeout_ms: 5000,
    }
}

/// Scripted transport for HELLO retry/reopen tests.
struct ScriptedHelloTransport {
    parser: StreamParser,
    rx: VecDeque<u8>,
    writes: usize,
    /// Ignore the first `drop_hellos` HELLO_REQ packets before replying.
    drop_hellos: usize,
    /// If set, reply using `seq = 1` even when answering a later retry (simulates a delayed
    /// reply to the first attempt arriving right after the client sent attempt 2).
    reply_with_seq_override: Option<u16>,
    /// Prepend an unsolicited `EvtSessionExit` before the HELLO_RESP (simulates a stale exit
    /// from a prior session winding down).
    prepend_stale_exit: bool,
    /// Reply with a protocol error instead of HELLO_RESP.
    reply_error: bool,
    /// Fail writes with this I/O error kind.
    write_err: Option<io::ErrorKind>,
    fw_version: u16,
}

impl ScriptedHelloTransport {
    fn new(drop_hellos: usize) -> Self {
        Self {
            parser: StreamParser::new(),
            rx: VecDeque::new(),
            writes: 0,
            drop_hellos,
            reply_with_seq_override: None,
            prepend_stale_exit: false,
            reply_error: false,
            write_err: None,
            fw_version: 405,
        }
    }
}

impl Transport for ScriptedHelloTransport {
    fn write_all(&mut self, data: &[u8]) -> io::Result<()> {
        if let Some(kind) = self.write_err {
            return Err(io::Error::new(kind, "simulated write error"));
        }
        for pkt in self.parser.feed(data).into_iter().flatten() {
            if pkt.msg_type().ok() == Some(MsgType::HelloReq) {
                self.writes += 1;
                if self.writes <= self.drop_hellos {
                    continue;
                }
                if self.prepend_stale_exit {
                    let exit = Packet::encode(MsgType::EvtSessionExit, 0, 99, 0, &[1, 0]).unwrap();
                    self.rx.extend(exit);
                }
                let reply_seq = self.reply_with_seq_override.unwrap_or(pkt.header.seq);
                let resp = if self.reply_error {
                    Packet::encode(
                        MsgType::HelloResp,
                        flags::ERROR,
                        reply_seq,
                        StatusCode::ErrInvalidArg as u16,
                        b"bad hello",
                    )
                    .unwrap()
                } else {
                    Packet::encode(
                        MsgType::HelloResp,
                        0,
                        reply_seq,
                        0,
                        &sample_hello_resp(self.fw_version).to_bytes(),
                    )
                    .unwrap()
                };
                self.rx.extend(resp);
            }
        }
        Ok(())
    }

    fn read_chunk(&mut self, buf: &mut [u8], _timeout: Duration) -> io::Result<usize> {
        let n = buf.len().min(self.rx.len());
        for slot in buf.iter_mut().take(n) {
            *slot = self.rx.pop_front().unwrap_or(0);
        }
        Ok(n)
    }
}

fn fast_connect_policy() -> ConnectRetryPolicy {
    ConnectRetryPolicy {
        open_attempts: 3,
        hello_attempts: 2,
        hello_timeout: Duration::from_millis(5),
        reopen_delay: Duration::ZERO,
    }
}

#[test]
fn hello_retries_and_recovers_when_first_request_is_dropped() {
    let mut client = ProtocolClient::new(ScriptedHelloTransport::new(1));
    let hello = client
        .hello_with_retries(3, Duration::from_millis(5))
        .unwrap();
    assert_eq!(hello.fw_version, 405);
    assert_eq!(client.into_inner().writes, 2);
}

#[test]
fn hello_accepts_delayed_reply_for_earlier_seq_and_drops_stale_exit() {
    let mut t = ScriptedHelloTransport::new(1);
    t.reply_with_seq_override = Some(1);
    t.prepend_stale_exit = true;
    let mut client = ProtocolClient::new(t);
    let hello = client
        .hello_with_retries(3, Duration::from_millis(5))
        .unwrap();
    assert_eq!(hello.fw_version, 405);
    // Stale EvtSessionExit that arrived before HELLO_RESP must not leak into the new stream.
    let pending = client.poll_packets(Duration::from_millis(1)).unwrap();
    assert!(pending.is_empty(), "stale pre-HELLO events must be cleared");
}

#[test]
fn connect_with_reopen_recovers_when_first_open_handle_never_answers() {
    let opens = Cell::new(0usize);
    let (client, hello) = connect_with_reopen(
        || {
            let n = opens.get() + 1;
            opens.set(n);
            // First handle is wedged (simulates freshly enumerated Windows usbser.sys);
            // second handle answers immediately.
            Ok(ScriptedHelloTransport::new(if n == 1 { 100 } else { 0 }))
        },
        fast_connect_policy(),
    )
    .unwrap();
    assert_eq!(opens.get(), 2);
    assert_eq!(hello.fw_version, 405);
    assert_eq!(client.into_inner().writes, 1);
}

#[test]
fn connect_with_reopen_does_not_retry_busy_io_or_device_errors() {
    let opens = Cell::new(0usize);
    let err = connect_with_reopen(
        || {
            opens.set(opens.get() + 1);
            Err::<ScriptedHelloTransport, _>(io_err(io::ErrorKind::ResourceBusy, "port busy"))
        },
        fast_connect_policy(),
    )
    .err()
    .unwrap();
    assert_eq!(opens.get(), 1);
    assert_eq!(classify_connect_error(&err), ConnectErrorKind::Busy);

    let opens_io = Cell::new(0usize);
    let err_io = connect_with_reopen(
        || {
            opens_io.set(opens_io.get() + 1);
            let mut t = ScriptedHelloTransport::new(0);
            t.write_err = Some(io::ErrorKind::BrokenPipe);
            Ok(t)
        },
        fast_connect_policy(),
    )
    .err()
    .unwrap();
    assert_eq!(opens_io.get(), 1);
    assert!(matches!(err_io, ProtocolError::Io(_)));

    let opens_dev = Cell::new(0usize);
    let err_dev = connect_with_reopen(
        || {
            opens_dev.set(opens_dev.get() + 1);
            let mut t = ScriptedHelloTransport::new(0);
            t.reply_error = true;
            Ok(t)
        },
        fast_connect_policy(),
    )
    .err()
    .unwrap();
    assert_eq!(opens_dev.get(), 1);
    assert!(matches!(err_dev, ProtocolError::DeviceError { .. }));
}

#[test]
fn connect_with_reopen_returns_timeout_after_all_passes_exhausted() {
    let opens = Cell::new(0usize);
    let err = connect_with_reopen(
        || {
            opens.set(opens.get() + 1);
            Ok(ScriptedHelloTransport::new(100))
        },
        fast_connect_policy(),
    )
    .err()
    .unwrap();
    assert_eq!(opens.get(), 3);
    assert!(matches!(err, ProtocolError::Timeout(2)));
    assert_eq!(classify_connect_error(&err), ConnectErrorKind::Protocol);
}
