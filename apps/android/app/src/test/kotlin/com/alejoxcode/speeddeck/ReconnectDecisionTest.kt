package com.alejoxcode.speeddeck

import org.junit.Assert.assertEquals
import org.junit.Test

class ReconnectDecisionTest {
    private val savedAddress = "http://192.168.10.17:4545/"
    private val newAddress = "http://192.168.10.19:4545/"
    private val saved = SavedDesktop(savedAddress, "studio-id", "Studio")
    private val studioHere = DiscoveredDesktop("Studio (1)", "studio-id", "Studio", savedAddress)
    private val studioElsewhere = DiscoveredDesktop("Studio (2)", "studio-id", "Studio", newAddress)
    private val other = DiscoveredDesktop("Other (3)", "other-id", "Other", savedAddress)

    private fun decide(
        found: List<DiscoveredDesktop>,
        state: SavedAddressState,
        declined: Set<String> = emptySet(),
        desktop: SavedDesktop = saved,
    ) = ReconnectDecision.decide(desktop, found, state, declined)

    @Test
    fun `asks before following the saved id to a new address when the saved address does not answer`() {
        assertEquals(ReconnectDecision.Ask(studioElsewhere), decide(listOf(other, studioElsewhere), SavedAddressState.UNREACHABLE))
    }

    @Test
    fun `ignores an announcement at a new address while the saved address answers`() {
        assertEquals(ReconnectDecision.Ignore, decide(listOf(studioElsewhere), SavedAddressState.ANSWERS))
    }

    @Test
    fun `ignores an announcement at a new address while the deck is still loading`() {
        assertEquals(ReconnectDecision.Ignore, decide(listOf(studioElsewhere), SavedAddressState.LOADING))
    }

    @Test
    fun `does not ask again for an address the user declined during this run`() {
        assertEquals(
            ReconnectDecision.Ignore,
            decide(listOf(studioElsewhere), SavedAddressState.UNREACHABLE, declined = setOf(newAddress)),
        )
    }

    @Test
    fun `still asks for a different new address after one was declined`() {
        val third = studioElsewhere.copy(address = "http://192.168.10.30:4545/")

        assertEquals(
            ReconnectDecision.Ask(third),
            decide(listOf(third), SavedAddressState.UNREACHABLE, declined = setOf(newAddress)),
        )
    }

    @Test
    fun `recognises the saved computer at the saved address whatever the deck state`() {
        for (state in SavedAddressState.entries) {
            assertEquals(ReconnectDecision.Same(studioHere), decide(listOf(other.copy(address = newAddress), studioHere), state))
        }
    }

    @Test
    fun `ignores other computers, even one that took the saved address`() {
        for (state in SavedAddressState.entries) {
            assertEquals(ReconnectDecision.Ignore, decide(listOf(other), state))
        }
        assertEquals(ReconnectDecision.Ignore, decide(emptyList(), SavedAddressState.UNREACHABLE))
    }

    @Test
    fun `learns the id of a computer paired by address only from an announcement at that address`() {
        val pairedByQr = SavedDesktop(savedAddress, desktopId = null)

        assertEquals(
            ReconnectDecision.Same(studioHere),
            decide(listOf(studioElsewhere.copy(id = "x"), studioHere), SavedAddressState.LOADING, desktop = pairedByQr),
        )
        assertEquals(
            ReconnectDecision.Ignore,
            decide(listOf(studioElsewhere), SavedAddressState.UNREACHABLE, desktop = pairedByQr),
        )
    }
}
