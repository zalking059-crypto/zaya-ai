p = 'public/js/app.js'
s = open(p).read()

# The usage block landed in the middle of the errorMessage doc comment.
# Move the comment opener to just above errorMessage and close the meter block.
broken_start = """/**
/* ------------------------------------------------------------ usage meter */"""
fixed_start = """/* ------------------------------------------------------------ usage meter */"""
assert broken_start in s
s = s.replace(broken_start, fixed_start, 1)

old = """ * One place that turns a server error code into a sentence a person can act on.
 * Provider text never reaches this function, so nothing technical leaks through.
 */
function errorMessage(code, meta = {}) {"""
new = """/**
 * One place that turns a server error code into a sentence a person can act on.
 * Provider text never reaches this function, so nothing technical leaks through.
 */
function errorMessage(code, meta = {}) {"""
assert old in s
s = s.replace(old, new, 1)
open(p, 'w').write(s)
print('comment repaired')
