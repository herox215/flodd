// `w.call("Text.backwards", ..)`. What a function gives back is the answer.
export default {
  backwards: text => [...text].reverse().join(""),
}
