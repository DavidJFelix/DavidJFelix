use std::{error::Error, fs};

const INPUT_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../inputs/day5.txt");

type Stacks = Vec<Vec<char>>;

#[derive(Clone, Copy)]
struct Move {
    count: usize,
    from: usize,
    to: usize,
}

#[derive(Clone, Copy)]
enum Crane {
    OneAtATime,
    ManyAtOnce,
}

fn parse_stacks(drawing: &str) -> Result<Stacks, Box<dyn Error>> {
    // Read the drawing bottom-up: the stack labels first, then each row of crates from the floor.
    let mut rows = drawing.lines().rev();
    let labels = rows.next().ok_or("the drawing has no stack labels")?;
    let mut stacks: Stacks = vec![Vec::new(); labels.split_whitespace().count()];
    for row in rows {
        for (stack, item) in stacks.iter_mut().zip(row.chars().skip(1).step_by(4)) {
            if item != ' ' {
                stack.push(item);
            }
        }
    }
    Ok(stacks)
}

fn stack_index(label: &str) -> Result<usize, Box<dyn Error>> {
    let index = label
        .parse::<usize>()?
        .checked_sub(1)
        .ok_or("stack labels start at 1")?;
    Ok(index)
}

fn parse_move(line: &str) -> Result<Move, Box<dyn Error>> {
    match line.split_whitespace().collect::<Vec<_>>().as_slice() {
        ["move", count, "from", from, "to", to] => Ok(Move {
            count: count.parse()?,
            from: stack_index(from)?,
            to: stack_index(to)?,
        }),
        _ => Err(format!("not a move: {line:?}").into()),
    }
}

fn rearrange(stacks: &Stacks, moves: &[Move], crane: Crane) -> Result<String, Box<dyn Error>> {
    let mut stacks = stacks.clone();
    for &Move { count, from, to } in moves {
        let source = stacks.get_mut(from).ok_or("no stack to move crates from")?;
        let remaining = source
            .len()
            .checked_sub(count)
            .ok_or("not enough crates to move")?;
        let mut lifted = source.split_off(remaining);
        if matches!(crane, Crane::OneAtATime) {
            lifted.reverse();
        }
        stacks
            .get_mut(to)
            .ok_or("no stack to move crates to")?
            .extend(lifted);
    }
    Ok(stacks.iter().filter_map(|stack| stack.last()).collect())
}

fn main() -> Result<(), Box<dyn Error>> {
    let contents = fs::read_to_string(INPUT_PATH)?;
    let (drawing, procedure) = contents
        .split_once("\n\n")
        .ok_or("the input has no blank line between the drawing and the moves")?;
    let stacks = parse_stacks(drawing)?;
    let moves = procedure
        .lines()
        .map(parse_move)
        .collect::<Result<Vec<_>, _>>()?;

    println!("{}", rearrange(&stacks, &moves, Crane::OneAtATime)?);
    println!("{}", rearrange(&stacks, &moves, Crane::ManyAtOnce)?);
    Ok(())
}
