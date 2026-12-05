use std::collections::BTreeMap;

#[must_use]
pub fn can_construct_note(magazine: &[&str], note: &[&str]) -> bool {
    let available = count_words(magazine);
    count_words(note)
        .into_iter()
        .all(|(word, needed)| available.get(word).is_some_and(|&count| count >= needed))
}

fn count_words<'words>(words: &[&'words str]) -> BTreeMap<&'words str, usize> {
    words.iter().fold(BTreeMap::new(), |mut counts, &word| {
        counts
            .entry(word)
            .and_modify(|count: &mut usize| *count = count.saturating_add(1))
            .or_insert(1);
        counts
    })
}
