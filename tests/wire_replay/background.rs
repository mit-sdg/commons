use engine::Served;

use super::*;

pub(super) fn check_fixture_snapshots(steps: &[Step<'_>]) {
    let directory = JournalDirectory::new("background");
    let journal = persistence::open_with_snapshots(
        &directory.0,
        persistence::OpenMode::CreateIfMissing,
        2_048,
        crate::rebuild_snapshot,
    )
    .unwrap();
    let mut app = start_journal_app(START, SEED, Arc::default(), Some(journal)).unwrap();
    let differences = replay(steps, "Hosting.Forums~1", |step, now, seed, input| {
        let answer = execute(&mut app, step, now, seed, input);
        app.maintain_journal(now).unwrap();
        app.run_after(now, seed);
        app.maintain_journal(now).unwrap();
        answer
    });
    assert!(differences.is_empty(), "\n{}", differences.join("\n"));
    app.finish_journal().unwrap();
}

#[test]
fn live_snapshot_keeps_a_deleted_session_identity_mail_claim_and_timer() {
    use crate::{
        authenticating::values::{Password, Username},
        generated::SessioningSessionId,
        mailing::values::{Html, Recipient, Subject},
        notifying::values::Kind,
        posting::values::Content,
        timing::values::Topic,
    };
    use engine::Time;

    let directory = JournalDirectory::new("background");
    let journal = persistence::open_with_snapshots(
        &directory.0,
        persistence::OpenMode::CreateIfMissing,
        1,
        crate::rebuild_snapshot,
    )
    .unwrap();
    let mut app = start_journal_app(START, SEED, Arc::default(), Some(journal)).unwrap();
    app.without_reactions(START + 1, SEED, |direct| {
        let user = direct
            .authenticating
            .register(Username("alice".into()), Password("password123".into()))?;
        let post = direct.posting.create(user, Content("A post".into()))?;
        let key = direct
            .notifying
            .notify(user, Kind("reply".into()), post, None)?;
        let message = direct.mailing.enqueue(
            key,
            Recipient("alice@example.test".into()),
            Subject("Forum mail".into()),
            "A reply".into(),
            Html("<p>A reply</p>".into()),
        )?;
        direct.mailing.claim(message)?;
        let session = direct.sessioning.start(user)?;
        let deleted = direct.sessioning.start(user)?.token;
        direct.sessioning.end(deleted)?;
        direct.timing.schedule(
            SessioningSessionId::from_ref(session.session.into()),
            Topic("snapshot".into()),
            Time(START + 500),
        )?;
        Ok(())
    })
    .unwrap();
    app.maintain_journal(START + 1).unwrap();
    app.finish_journal().unwrap();
    drop(app);
    let state = persistence::read_state(&directory.0).unwrap().state.blocks;
    let sessions = &state["Sessioning.Sessions"];
    assert!(sessions.counter.unwrap() > sessions.rows.len() as u64);
    assert!(!sessions.rows.contains_key(&format!(
        "Sessioning.Sessions~{}",
        sessions.counter.unwrap()
    )));
    assert!(state["Mailing.Messages"].rows.values().any(|row| {
        row.required_field("stage")
            .and_then(|stage| stage.required_field("kind"))
            == Ok(&Value::String("Attempting".into()))
    }));
    assert!(!state["Timing.Jobs"].rows.is_empty());
}
