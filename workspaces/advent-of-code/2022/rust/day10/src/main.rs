use std::fs;

use color_eyre::eyre::eyre;

const INPUT_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../inputs/day10.txt");
const SIGNAL_CYCLES: [i64; 6] = [20, 60, 100, 140, 180, 220];
const SCREEN_WIDTH: usize = 40;
const SCREEN_HEIGHT: usize = 6;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Instruction {
    Noop,
    AddX(i64),
}

// cSpell:words addx -- the add instruction of the puzzle CPU
fn parse_instruction(line: &str) -> color_eyre::Result<Instruction> {
    match line.split_once(' ') {
        None if line == "noop" => Ok(Instruction::Noop),
        Some(("addx", value)) => Ok(Instruction::AddX(value.parse()?)),
        _ => Err(eyre!("not an instruction: {line:?}")),
    }
}

// Returns the value of the X register during each cycle, starting with cycle 1.
fn register_values(instructions: &[Instruction]) -> color_eyre::Result<Vec<i64>> {
    let mut x = 1_i64;
    let mut values = Vec::new();
    for instruction in instructions {
        match *instruction {
            Instruction::Noop => values.push(x),
            Instruction::AddX(value) => {
                values.extend([x, x]);
                x = x
                    .checked_add(value)
                    .ok_or_else(|| eyre!("the X register overflowed"))?;
            }
        }
    }
    Ok(values)
}

fn main() -> color_eyre::Result<()> {
    color_eyre::install()?;
    let contents = fs::read_to_string(INPUT_PATH)?;
    let instructions = contents
        .lines()
        .map(parse_instruction)
        .collect::<color_eyre::Result<Vec<_>>>()?;
    let values = register_values(&instructions)?;

    let p1_sum = values
        .iter()
        .zip(1_i64..)
        .filter(|(_, cycle)| SIGNAL_CYCLES.contains(cycle))
        .map(|(&x, cycle)| x.checked_mul(cycle))
        .sum::<Option<i64>>()
        .ok_or_else(|| eyre!("the signal strength overflowed"))?;
    println!("{p1_sum}");

    let width = i64::try_from(SCREEN_WIDTH)?;
    let screen = values
        .iter()
        .take(SCREEN_WIDTH.saturating_mul(SCREEN_HEIGHT))
        .zip((0..width).cycle())
        .map(|(&x, position)| if x.abs_diff(position) <= 1 { '#' } else { '.' })
        .collect::<Vec<char>>();
    for row in screen.chunks(SCREEN_WIDTH) {
        println!("{}", row.iter().collect::<String>());
    }
    Ok(())
}
