package com.alejoxcode.speeddeck

/** Whether the saved computer's address is answering, as far as the deck knows. */
enum class SavedAddressState {
    /** The deck loaded from the saved address. */
    ANSWERS,

    /** The deck is still loading; nothing is known yet. */
    LOADING,

    /** The deck could not be loaded from the saved address. */
    UNREACHABLE,
}

/**
 * What the deck does with the computers announced on the network.
 *
 * The desktop id is public (`/api/health`), so any device on the network can announce it. An
 * announcement of the saved id at another address is therefore never followed silently: it is only
 * offered to the user, and only while the saved address does not answer.
 */
sealed interface ReconnectDecision {
    /** Nothing to do: the saved computer is not announced, or the announcement must not be followed. */
    data object Ignore : ReconnectDecision

    /** The saved computer, announced at the saved address: its id and name can be learned. */
    data class Same(val desktop: DiscoveredDesktop) : ReconnectDecision

    /** The saved computer's id at a new address, while the saved address does not answer: ask the user. */
    data class Ask(val desktop: DiscoveredDesktop) : ReconnectDecision

    companion object {
        /**
         * @param declinedAddresses addresses the user already answered "Not now" for during this run.
         */
        fun decide(
            saved: SavedDesktop,
            discovered: List<DiscoveredDesktop>,
            savedAddress: SavedAddressState,
            declinedAddresses: Set<String>,
        ): ReconnectDecision {
            val found = ReconnectRule.find(saved, discovered) ?: return Ignore
            return when {
                !ReconnectRule.addressChanged(saved, found) -> Same(found)
                savedAddress != SavedAddressState.UNREACHABLE -> Ignore
                found.address in declinedAddresses -> Ignore
                else -> Ask(found)
            }
        }
    }
}
