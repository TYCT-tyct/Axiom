package protocol

// The budget the arguments of a Gemini reply's held calls are charged to (GeminiReply.mem).

// Release gives back what the reply holds of the budget. It is safe to call more than once.
func (g *GeminiReply) Release() {
	g.mem.Refund(g.argsHeld)
	g.argsHeld, g.args = 0, nil
}

// holdArgs adds a call's arguments to what is held, charging the capacity they grow it by.
func (g *GeminiReply) holdArgs(i int, more string) {
	before := cap(g.args[i])
	g.args[i] = append(g.args[i], more...)
	if grown := int64(cap(g.args[i]) - before); grown > 0 && g.err == nil {
		if !g.mem.Charge(grown) {
			g.err = ErrMemory
			return
		}
		g.argsHeld += grown
	}
}
