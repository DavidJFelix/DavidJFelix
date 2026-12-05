use std::fs;

use camino::Utf8PathBuf;
use color_eyre::eyre::eyre;
use id_tree::{InsertBehavior, Node, Tree};
use nom::{
    Finish, IResult, Parser,
    branch::alt,
    bytes::complete::{tag, take_while1},
    combinator::{all_consuming, map},
    sequence::{preceded, separated_pair},
};

const INPUT_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../inputs/day7.txt");
const TOTAL_SPACE: u64 = 70_000_000;
const NEEDED_FREE_SPACE: u64 = 30_000_000;
const SMALL_DIRECTORY_LIMIT: u64 = 100_000;

fn parse_path(input: &str) -> IResult<&str, Utf8PathBuf> {
    map(
        take_while1(|character: char| "abcdefghijklmnopqrstuvwxyz./".contains(character)),
        Into::into,
    )
    .parse(input)
}

#[derive(Debug)]
struct Ls;

fn parse_ls(input: &str) -> IResult<&str, Ls> {
    map(tag("ls"), |_| Ls).parse(input)
}

#[derive(Debug)]
struct Cd(Utf8PathBuf);

fn parse_cd(input: &str) -> IResult<&str, Cd> {
    map(preceded(tag("cd "), parse_path), Cd).parse(input)
}

#[derive(Debug)]
enum Command {
    Ls,
    Cd(Utf8PathBuf),
}

impl From<Ls> for Command {
    fn from(_ls: Ls) -> Self {
        Self::Ls
    }
}

impl From<Cd> for Command {
    fn from(cd: Cd) -> Self {
        Self::Cd(cd.0)
    }
}

fn parse_command(input: &str) -> IResult<&str, Command> {
    let (input, _) = tag("$ ").parse(input)?;
    alt((map(parse_ls, Into::into), map(parse_cd, Into::into))).parse(input)
}

#[derive(Debug)]
enum Output {
    Dir,
    File(u64),
}

fn parse_output(input: &str) -> IResult<&str, Output> {
    let parse_file = map(
        separated_pair(nom::character::complete::u64, tag(" "), parse_path),
        |(size, _)| Output::File(size),
    );
    let parse_dir = map(preceded(tag("dir "), parse_path), |_| Output::Dir);

    alt((parse_file, parse_dir)).parse(input)
}

#[derive(Debug)]
enum Line {
    Command(Command),
    Output(Output),
}

fn parse_line(input: &str) -> IResult<&str, Line> {
    alt((
        map(parse_command, Line::Command),
        map(parse_output, Line::Output),
    ))
    .parse(input)
}

#[derive(Debug)]
struct FileNode {
    size: u64,
}

fn total_size(tree: &Tree<FileNode>, node: &Node<FileNode>) -> color_eyre::Result<u64> {
    node.children()
        .iter()
        .try_fold(node.data().size, |total, child| {
            total
                .checked_add(total_size(tree, tree.get(child)?)?)
                .ok_or_else(|| eyre!("the total size does not fit in a u64"))
        })
}

fn main() -> color_eyre::Result<()> {
    color_eyre::install()?;

    let contents = fs::read_to_string(INPUT_PATH)?;
    let lines = contents
        .lines()
        .map(|line| {
            all_consuming(parse_line)
                .parse(line)
                .finish()
                .map(|(_, parsed)| parsed)
                .map_err(|error| eyre!("cannot parse {line:?}: {error}"))
        })
        .collect::<color_eyre::Result<Vec<_>>>()?;

    let mut tree = Tree::<FileNode>::new();
    let root = tree.insert(Node::new(FileNode { size: 0 }), InsertBehavior::AsRoot)?;

    let mut curr = root.clone();

    for line in lines {
        match line {
            Line::Command(cmd) => match cmd {
                Command::Ls => {}
                Command::Cd(path) => match path.as_str() {
                    "/" => {}
                    ".." => {
                        curr = tree
                            .get(&curr)?
                            .parent()
                            .ok_or_else(|| eyre!("cannot leave the root directory"))?
                            .clone();
                    }
                    _ => {
                        let node = Node::new(FileNode { size: 0 });
                        curr = tree.insert(node, InsertBehavior::UnderNode(&curr))?;
                    }
                },
            },
            Line::Output(entry) => match entry {
                Output::Dir => {}
                Output::File(size) => {
                    let node = Node::new(FileNode { size });
                    tree.insert(node, InsertBehavior::UnderNode(&curr))?;
                }
            },
        }
    }

    let directory_sizes = tree
        .traverse_pre_order(&root)?
        .filter(|node| !node.children().is_empty())
        .map(|node| total_size(&tree, node))
        .collect::<color_eyre::Result<Vec<u64>>>()?;

    // Part 1
    let sum = directory_sizes
        .iter()
        .filter(|&&size| size <= SMALL_DIRECTORY_LIMIT)
        .sum::<u64>();
    println!("{sum}");

    // Part 2
    let used_space = total_size(&tree, tree.get(&root)?)?;
    let free_space = TOTAL_SPACE
        .checked_sub(used_space)
        .ok_or_else(|| eyre!("the files use more than the total space"))?;
    let minimum_space_to_free = NEEDED_FREE_SPACE
        .checked_sub(free_space)
        .ok_or_else(|| eyre!("there is already enough free space"))?;

    let removed_dir_size = directory_sizes
        .iter()
        .filter(|&&size| size >= minimum_space_to_free)
        .min()
        .ok_or_else(|| eyre!("no directory is large enough to free the space"))?;
    println!("{removed_dir_size}");

    Ok(())
}
