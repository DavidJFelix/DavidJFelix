mod container_ids;

use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::ExitCode;

use crate::container_ids::{parse, product_of_three_least_common, product_of_three_most_common};

const DEFAULT_INPUT_PATH: &str =
    concat!(env!("CARGO_MANIFEST_DIR"), "/../../../../inputs/day1.txt");

fn main() -> ExitCode {
    let input_path = env::args_os()
        .nth(1)
        .map_or_else(|| PathBuf::from(DEFAULT_INPUT_PATH), PathBuf::from);
    let ids = fs::read_to_string(&input_path)
        .map_err(|error| format!("cannot read {}: {error}", input_path.display()))
        .and_then(|input| {
            parse(&input).map_err(|error| format!("{}: {error}", input_path.display()))
        });
    match ids {
        Ok(ids) => print_answers(&ids),
        Err(message) => {
            eprintln!("{message}");
            ExitCode::FAILURE
        }
    }
}

fn print_answers(ids: &[u64]) -> ExitCode {
    let answers = [
        ("part one", product_of_three_most_common(ids)),
        ("part two", product_of_three_least_common(ids)),
    ];
    for (part, answer) in &answers {
        match answer {
            Ok(product) => println!("{part}: {product}"),
            Err(error) => eprintln!("{part}: {error}"),
        }
    }
    if answers.iter().all(|(_, answer)| answer.is_ok()) {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    }
}
