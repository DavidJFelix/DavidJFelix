mod container_ids;

use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::ExitCode;

use crate::container_ids::product_of_three_most_common;

const DEFAULT_INPUT_PATH: &str =
    concat!(env!("CARGO_MANIFEST_DIR"), "/../../../../inputs/day1.txt");

fn main() -> ExitCode {
    let input_path = env::args_os()
        .nth(1)
        .map_or_else(|| PathBuf::from(DEFAULT_INPUT_PATH), PathBuf::from);
    let answer = fs::read_to_string(&input_path)
        .map_err(|error| format!("cannot read {}: {error}", input_path.display()))
        .and_then(|input| {
            product_of_three_most_common(&input)
                .map_err(|error| format!("{}: {error}", input_path.display()))
        });
    match answer {
        Ok(product) => {
            println!("{product}");
            ExitCode::SUCCESS
        }
        Err(message) => {
            eprintln!("{message}");
            ExitCode::FAILURE
        }
    }
}
