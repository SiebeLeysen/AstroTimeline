const PREFIXES: [&str; 3] = ["M", "NGC", "IC"];

fn is_digits(s: &str) -> bool {
    !s.is_empty() && s.chars().all(|c| c.is_ascii_digit())
}

// Finds catalogue designations such as M31, NGC 7000 or IC_1396 in a file name.
pub fn extract_target(
    filename: &str,
) -> Option<String> {
    let upper = filename.to_uppercase();

    let tokens: Vec<&str> = upper
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|t| !t.is_empty())
        .collect();

    for (i, token) in tokens.iter().enumerate() {
        let split = token
            .find(|c: char| c.is_ascii_digit())
            .unwrap_or(token.len());

        let (letters, digits) = token.split_at(split);

        if !PREFIXES.contains(&letters) {
            continue;
        }

        if is_digits(digits) {
            return Some(format!("{}{}", letters, digits));
        }

        if digits.is_empty() {
            if let Some(next) = tokens.get(i + 1) {
                if is_digits(next) {
                    return Some(format!("{}{}", letters, next));
                }
            }
        }
    }

    None
}