mod robot;

use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::ExitCode;

use crate::robot::{parse, rearrange_furthest_first, total_distance};

const DEFAULT_INPUT_PATH: &str =
    concat!(env!("CARGO_MANIFEST_DIR"), "/../../../../inputs/day2.txt");

fn main() -> ExitCode {
    let input_path = env::args_os()
        .nth(1)
        .map_or_else(|| PathBuf::from(DEFAULT_INPUT_PATH), PathBuf::from);
    let program = fs::read_to_string(&input_path)
        .map_err(|error| format!("cannot read {}: {error}", input_path.display()))
        .and_then(|input| {
            parse(&input).map_err(|error| format!("{}: {error}", input_path.display()))
        });
    match program {
        Ok(program) => {
            println!("part one: {}", total_distance(&program));
            println!(
                "part two: {}",
                total_distance(&rearrange_furthest_first(&program))
            );
            ExitCode::SUCCESS
        }
        Err(message) => {
            eprintln!("{message}");
            ExitCode::FAILURE
        }
    }
}
