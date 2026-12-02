//! A patient's visitor book against the real binary, with no chain and no model (`visit.rs`).
//!
//! What can be proven without a cluster: the book is readable by anybody, a note that cannot be
//! kept is refused in words before anything is looked up, the window stops a flood, hiding a note
//! takes the team's secret, and nothing goes on chain while the door does not let the relay pay.
//! What a note does for a patient the ward can describe — her answer, the memo — needs a board with
//! her on it, and is covered in `visit.rs` and by hand on staging.

use serde_json::{json, Value};
use std::io::{BufRead, BufReader};
use std::process::{Child, Command, Stdio};

struct Server {
    child: Child,
    port: u16,
    state: std::path::PathBuf,
}

impl Drop for Server {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = std::fs::remove_dir_all(&self.state);
    }
}

impl Server {
    fn ward(door: &str, tag: &str) -> Server {
        let state = std::env::temp_dir().join(format!("vitals-visit-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&state);
        let mut child = Command::new(env!("CARGO_BIN_EXE_vitals-web"))
            .env("VITALS_WEB_BIND", "127.0.0.1:0")
            .env("VITALS_STATE_DIR", &state)
            .env("VITALS_WORLD", "1")
            .env("VITALS_WARD_DOOR", door)
            .env("VITALS_DOOR_TOKEN", "the-door-token")
            .env_remove("VITALS_PROGRAM_ID")
            .env_remove("VITALS_TOKEN")
            .env_remove("HEIMDALL_API_KEY")
            .env_remove("VITALS_VERTEX_URL")
            .stdout(Stdio::piped())
            .spawn()
            .expect("start vitals-web");
        let out = child.stdout.take().expect("stdout");
        let mut me = Server { child, port: 0, state };
        for line in BufReader::new(out).lines().map_while(Result::ok) {
            if let Some(a) = line.split("http://").nth(1) {
                me.port = a.trim().rsplit(':').next().and_then(|p| p.parse().ok()).unwrap_or(0);
                break;
            }
        }
        assert!(me.port > 0, "server never said what port it took");
        me
    }

    fn answer(r: Result<ureq::Response, ureq::Error>, url: &str) -> (u16, Value) {
        match r {
            Ok(res) => (res.status(), res.into_json().unwrap_or(Value::Null)),
            Err(ureq::Error::Status(c, res)) => (c, res.into_json().unwrap_or(Value::Null)),
            Err(e) => panic!("{url}: {e}"),
        }
    }

    fn get(&self, path: &str) -> (u16, Value) {
        let url = format!("http://127.0.0.1:{}{path}", self.port);
        Server::answer(ureq::get(&url).call(), &url)
    }

    fn post(&self, path: &str, body: &str, token: Option<&str>) -> (u16, Value) {
        let url = format!("http://127.0.0.1:{}{path}", self.port);
        let mut r = ureq::post(&url).set("Content-Type", "application/json");
        if let Some(t) = token {
            r = r.set("Authorization", &format!("Bearer {t}"));
        }
        Server::answer(r.send_string(body), &url)
    }
}

#[test]
fn anybody_can_read_a_book_and_an_empty_one_says_so() {
    let s = Server::ward("open", "read");
    let (code, v) = s.get("/api/ward/visits?patient=7");
    assert_eq!(code, 200, "{v}");
    assert_eq!(v["count"], 0);
    assert_eq!(v["notes"], json!([]));
    let (code, v) = s.get("/api/ward/visits");
    assert_eq!(code, 400, "a book with no patient is a question: {v}");
}

#[test]
fn a_note_that_cannot_be_kept_is_refused_in_words_and_a_flood_is_stopped() {
    let s = Server::ward("open", "write");
    let w = |body: &str| s.post("/api/ward/visit?patient=7", body, None);

    let (code, v) = w(&json!({ "text": "see https://spam.example" }).to_string());
    assert_eq!(code, 400);
    assert_eq!(v["error"], "no links, please — just your words", "the refusal is the one visit.rs wrote");

    let (code, v) = w("this is not json");
    assert_eq!(code, 400, "{v}");

    // A good note for a patient this ward cannot describe — there is no chain here, so none it can.
    let (code, v) = w(&json!({ "name": "Ana", "text": "get well soon" }).to_string());
    assert_eq!(code, 404, "{v}");
    assert!(v["error"].as_str().unwrap_or("").contains("no book"), "{v}");
    let (_, book) = s.get("/api/ward/visits?patient=7");
    assert_eq!(book["count"], 0, "and nothing was written for nobody");

    // Every note counts against the window, refused or not: three a minute from one address.
    let (code, v) = w(&json!({ "text": "again" }).to_string());
    assert_eq!(code, 429, "the fourth note in a minute is a flood: {v}");
    assert!(v["retry_in"].as_u64().is_some(), "and the answer says when to try again: {v}");
}

#[test]
fn hiding_a_note_is_the_teams_and_keeping_one_needs_a_door_that_lets_the_relay_pay() {
    let s = Server::ward("preview", "door");
    let (code, _) = s.post("/api/ward/visit/hide?patient=7&note=abc", "", None);
    assert_eq!(code, 401, "no token, no hiding");
    let (code, _) = s.post("/api/ward/visit/hide?patient=7&note=abc", "", Some("the-page-token"));
    assert_eq!(code, 401, "and not the page's token either");
    let (code, v) = s.post("/api/ward/visit/hide?patient=7&note=abc", "", Some("the-door-token"));
    assert_eq!(code, 404, "the team's token reaches the book, which has no such note: {v}");

    let (code, v) = s.get("/api/ward/visit/keep?patient=7&note=abc&player=4YpyZ2oM8jtxM9GwC61kUsnhMFvWkYatrWVZpiafqypz");
    assert_eq!(code, 409, "{v}");
    assert_eq!(v["door"], "preview", "a ward that lets nobody play does not pay for a memo either: {v}");
}
