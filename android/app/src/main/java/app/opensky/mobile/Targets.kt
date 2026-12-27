package app.opensky.mobile

import android.graphics.Rect
import android.os.Bundle
import android.text.InputType
import android.view.accessibility.AccessibilityNodeInfo as Node

data class Target(val key:Match, val node:Node)

private fun eligible(n:Node, rect:Rect, step:Step, root:Boolean):Boolean {
    val labels by lazy {
        listOfNotNull(n.contentDescription,n.hintText,if(n.isEditable) null else n.text)
            .map { normalized(it.toString()) }.filter { it.isNotEmpty() }
    }
    val actions by lazy { n.actionList.map { it.id } }
    return n.isEnabled && !rect.isEmpty && when(step.action){
        Action.BACK -> root
        Action.UP -> n.isScrollable && Node.ACTION_SCROLL_BACKWARD in actions
        Action.DOWN -> n.isScrollable && Node.ACTION_SCROLL_FORWARD in actions
        Action.CLICK -> n.isClickable && !n.isEditable && !n.isCheckable &&
            Node.ACTION_CLICK in actions && labels.isNotEmpty() && labels.all { it==step.label }
        Action.DRAFT -> n.isEditable && n.isFocused && Node.ACTION_SET_TEXT in actions &&
            (n.inputType and (InputType.TYPE_MASK_CLASS or InputType.TYPE_MASK_VARIATION)) == InputType.TYPE_CLASS_TEXT &&
            labels.isNotEmpty() && labels.all { it==step.label } &&
            (n.isShowingHintText || n.text.isNullOrEmpty())
    }
}

fun targets(root:Node, app:String, rotation:Int, step:Step):List<Target> {
    val matches=mutableListOf<Target>()
    var remaining=450
    fun visit(n:Node, path:String, depth:Int):Boolean {
        if (--remaining<0 || depth>32 || n.windowId!=root.windowId) return false
        if (!n.isVisibleToUser) return true
        if (n.isPassword || n.packageName?.toString()!=app) return false
        val rect=Rect().also { n.getBoundsInScreen(it) }
        if(eligible(n,rect,step,depth==0)) matches.add(Target(Match(app,n.windowId,rotation,path,
            "${n.viewIdResourceName}:${n.className}",listOf(rect.left,rect.top,rect.right,rect.bottom),step),n))
        if(matches.size>1 || n.childCount>remaining) return false
        for(i in 0 until n.childCount) {
            val child=n.getChild(i) ?: return false
            if(!visit(child,"$path/$i",depth+1)) return false
        }
        return true
    }
    return if(visit(root,"0",0)) matches else emptyList()
}

fun Target.dispatch(stillValid:()->Boolean={true},back:()->Boolean):Boolean {
    if(!node.refresh() || node.isPassword || !node.isVisibleToUser || !node.isEnabled) return false
    val rect=Rect().also { node.getBoundsInScreen(it) }
    if(node.packageName?.toString()!=key.app || node.windowId!=key.window ||
        "${node.viewIdResourceName}:${node.className}"!=key.id ||
        listOf(rect.left,rect.top,rect.right,rect.bottom)!=key.bounds ||
        !eligible(node,rect,key.step,key.path=="0") || !stillValid()) return false
    return when(key.step.action){
        Action.BACK -> back()
        Action.CLICK -> node.performAction(Node.ACTION_CLICK)
        Action.UP -> node.performAction(Node.ACTION_SCROLL_BACKWARD)
        Action.DOWN -> node.performAction(Node.ACTION_SCROLL_FORWARD)
        Action.DRAFT -> node.performAction(Node.ACTION_SET_TEXT,Bundle().apply {
            putCharSequence(Node.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,key.step.draft)
        })
    }
}
