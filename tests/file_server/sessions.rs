use commons::{Computing, generated::App};

use super::*;

fn reopen(scratch: &Scratch, now: u64) -> App {
    let journal = persistence::open(scratch.data(), OpenMode::Existing).unwrap();
    commons::start_with_journal(
        Computing::new("http://localhost:8080".into(), None),
        now,
        0,
        |_| Err(engine::EntropyUnavailable),
        Some(journal),
    )
    .unwrap()
}

fn contains(bytes: &[u8], text: &str) -> bool {
    bytes
        .windows(text.len())
        .any(|window| window == text.as_bytes())
}

#[test]
fn login_token_survives_a_checkpoint_and_logout_without_entering_storage_or_logs() {
    let scratch = Scratch::new("session-token");
    let mut server = Server::spawn(
        &scratch,
        u64::MAX,
        Some(&setup_verifier()),
        OpenMode::CreateIfMissing,
    );
    let client = server.ready(&scratch);
    let user = register(&client);
    let cookie = client.post("/api/auth/login", None, credentials()).cookie();
    let token = cookie.split_once('=').unwrap().1;
    server.kill();

    let log = fs::read(scratch.data().join("log-1")).unwrap();
    assert!(contains(&log, "\"tokenHash\":["));
    assert!(!contains(&log, token));
    let loaded = persistence::read_state(scratch.data()).unwrap();
    let app = reopen(&scratch, loaded.committed_now);
    app.checkpoint().unwrap();
    drop(app);
    let snapshot = fs::read(
        scratch
            .data()
            .join(format!("snap-{}", loaded.last_sequence)),
    )
    .unwrap();
    assert!(contains(&snapshot, "\"tokenHash\":["));
    assert!(!contains(&snapshot, token));

    let mut server = Server::spawn(&scratch, u64::MAX, None, OpenMode::Existing);
    let client = server.ready(&scratch);
    let me = client.post("/api/auth/me", Some(&cookie), json!({}));
    assert_eq!(me.json["user"], user);
    let logout = client.post("/api/auth/logout", Some(&cookie), json!({}));
    assert_eq!(logout.json["ok"], true);
    let me = client
        .send("/api/auth/me", Some(&cookie), Some(&json!({})))
        .unwrap();
    assert_eq!(me.status, 401);
    assert!(!scratch.log().contains(token));
}
