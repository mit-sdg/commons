use engine::persistence::migration::{Migrations, Result, SchemaVersion, Step};

use crate::generated::App;

const HISTORY: &[SchemaVersion<'_>] = &[SchemaVersion {
    version: "0001",
    json: include_bytes!("../schema/0001.json"),
}];

const STEPS: &[Step] = &[];

pub(crate) fn history() -> Result<Migrations<'static>> {
    Migrations::new(HISTORY, STEPS, &App::schema_description())
}

#[test]
fn schema_history_is_current() {
    assert!(history().is_ok(), "{:?}", history().err());
}
